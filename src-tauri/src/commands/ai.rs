use crate::db::Db;
use crate::error::{AppError, ErrorCode};
use crate::services::ai::gemini_image;
use crate::services::ai::hf_image::{
    self, HfKeyringStore, HfStatus, ImageBackend, ImageGenerateRequest, ImageGenerateResult,
};
use crate::services::ai::router::{self, AiConfig, Clients, Registry};
use crate::services::ai::{self, AiGenerateRequest, AiResult, AiStatus, Provider};
use crate::services::ai_log::{self, AiLogEntry};
use crate::services::projects::now_iso;
use crate::services::secrets::{self, KeyStore, KeyringStore};
use crate::services::settings;
use serde::Deserialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use ts_rs::TS;

pub struct AiState {
    pub clients: Clients,
    pub registry: Registry,
    pub hf_image: hf_image::HfImageClient,
}

impl AiState {
    pub fn production() -> Self {
        Self {
            clients: Clients::production(),
            registry: Registry::default(),
            hf_image: hf_image::HfImageClient::new(hf_image::DEFAULT_BASE_URL),
        }
    }
}

struct Resolved {
    cfg: AiConfig,
    provider: Provider,
    key: Option<String>,
    keyring_error: Option<AppError>,
}

fn lock(db: &Db) -> Result<std::sync::MutexGuard<'_, rusqlite::Connection>, AppError> {
    db.conn
        .lock()
        .map_err(|_| AppError::new(ErrorCode::Storage, "Database lock poisoned"))
}

fn resolve(db: &Db) -> Result<Resolved, AppError> {
    let all = {
        let conn = lock(db)?;
        settings::get_all(&conn)?
    };
    let text = |k: &str| {
        all.get(k)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string()
    };
    let cfg = AiConfig {
        preference: text("ai.providerPreference"),
        gemini_model: text("ai.geminiModel"),
        gemini_fast_model: text("ai.geminiFastModel"),
        ollama_model: text("ai.ollamaModel"),
    };
    let (key, keyring_error) =
        match secrets::resolve_gemini_key(&KeyringStore, secrets::env_gemini_key()) {
            Ok(found) => (found.map(|(k, _)| k), None),
            Err(e) => (None, Some(e)),
        };
    let provider = router::resolve_provider(&cfg.preference, key.is_some());
    Ok(Resolved {
        cfg,
        provider,
        key,
        keyring_error,
    })
}

/// Logging failures are swallowed so they can never fail a request.
fn log_outcome(
    db: &Db,
    operation: &str,
    provider: Provider,
    model: &str,
    result: &Result<AiResult, AppError>,
) {
    let Ok(conn) = db.conn.lock() else { return };
    let ts = now_iso();
    let _ = match result {
        Ok(r) => ai_log::record(
            &conn,
            &ts,
            operation,
            provider.as_str(),
            &r.model,
            Ok(&r.text),
        ),
        Err(e) => ai_log::record(
            &conn,
            &ts,
            operation,
            provider.as_str(),
            model,
            Err(&e.message),
        ),
    };
}

#[tauri::command]
pub async fn ai_generate(
    db: State<'_, Db>,
    ai: State<'_, AiState>,
    req: AiGenerateRequest,
    on_chunk: Channel<String>,
) -> Result<AiResult, AppError> {
    let request_id = req.request_id.clone();
    let valid = ai::validate(req)?;
    let resolved = resolve(&db)?;
    let model_label = valid
        .model
        .clone()
        .unwrap_or_else(|| match resolved.provider {
            Provider::Gemini => resolved.cfg.gemini_model.clone(),
            Provider::Ollama if !resolved.cfg.ollama_model.is_empty() => {
                resolved.cfg.ollama_model.clone()
            }
            Provider::Ollama => "ollama".to_string(),
        });
    let cancel = ai.registry.register(&request_id)?;

    let result = if resolved.provider == Provider::Gemini
        && resolved.key.is_none()
        && resolved.keyring_error.is_some()
    {
        Err(resolved.keyring_error.clone().expect("checked"))
    } else {
        let send = move |chunk: &str| {
            let _ = on_chunk.send(chunk.to_string());
        };
        router::execute(
            &ai.clients,
            &resolved.cfg,
            resolved.provider,
            resolved.key.as_deref(),
            &valid,
            &cancel,
            &send,
        )
        .await
    };

    ai.registry.finish(&request_id);
    log_outcome(
        &db,
        &valid.operation,
        resolved.provider,
        &model_label,
        &result,
    );
    result
}

#[tauri::command]
pub fn ai_cancel(ai: State<'_, AiState>, request_id: String) -> bool {
    ai.registry.cancel(&request_id)
}

#[tauri::command]
pub async fn ai_status(db: State<'_, Db>, ai: State<'_, AiState>) -> Result<AiStatus, AppError> {
    let resolved = resolve(&db)?;
    Ok(router::status(
        &ai.clients,
        &resolved.cfg,
        resolved.provider,
        resolved.key.is_some(),
    )
    .await)
}

#[derive(Debug, serde::Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct AiModelCatalog {
    /// Gemini models that support text generation. Empty when no key is configured or the lookup failed.
    pub gemini: Vec<String>,
    pub gemini_error: Option<String>,
    /// Models installed in the local Ollama.
    pub ollama: Vec<String>,
    pub ollama_error: Option<String>,
}

/// Both providers' selectable models. The Gemini key is used here and never leaves the backend.
#[tauri::command]
pub async fn ai_list_models(
    db: State<'_, Db>,
    ai: State<'_, AiState>,
) -> Result<AiModelCatalog, AppError> {
    let resolved = resolve(&db)?;
    let (gemini, gemini_error) = match resolved.key.as_deref() {
        None => (
            Vec::new(),
            Some("Add a Gemini API key to list Gemini models.".to_string()),
        ),
        Some(key) => match ai.clients.gemini.list_models(key).await {
            Ok(models) => (models, None),
            Err(e) => (Vec::new(), Some(e.message)),
        },
    };
    let (ollama, ollama_error) = match ai.clients.ollama.status_models().await {
        Ok(models) => (models, None),
        Err(e) => (Vec::new(), Some(e.message)),
    };
    Ok(AiModelCatalog {
        gemini,
        gemini_error,
        ollama,
        ollama_error,
    })
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct AiLogQuery {
    pub limit: Option<i64>,
    pub before: Option<i64>,
}

#[tauri::command]
pub fn ai_log_list(db: State<'_, Db>, query: AiLogQuery) -> Result<Vec<AiLogEntry>, AppError> {
    let conn = lock(&db)?;
    ai_log::list(&conn, query.limit, query.before)
}

/// `path` comes from the native save dialog. It must be absolute, end in .jsonl, and sit in an existing folder.
fn checked_export_path(path: &str) -> Result<PathBuf, AppError> {
    let p = Path::new(path);
    let ext_ok = p
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("jsonl"));
    if !p.is_absolute() || !ext_ok || !p.parent().is_some_and(Path::is_dir) || p.is_dir() {
        return Err(AppError::new(
            ErrorCode::Validation,
            "Choose a .jsonl file in an existing folder.",
        ));
    }
    Ok(p.to_path_buf())
}

/// Lets the UI log an error it detected itself (for example invalid model output) alongside gateway entries.
#[tauri::command]
pub fn ai_log_record_error(
    db: State<'_, Db>,
    operation: String,
    provider: Option<String>,
    model: Option<String>,
    message: String,
) -> Result<(), AppError> {
    let conn = lock(&db)?;
    ai_log::record_client_error(
        &conn,
        &now_iso(),
        &operation,
        provider.as_deref(),
        model.as_deref(),
        &message,
    )
}

#[tauri::command]
pub fn ai_log_export(db: State<'_, Db>, path: String) -> Result<(), AppError> {
    let target = checked_export_path(&path)?;
    let text = {
        let conn = lock(&db)?;
        ai_log::export_jsonl(&conn)?
    };
    std::fs::write(target, text)?;
    Ok(())
}

/// One-shot import of the legacy JSONL file and the WebView's localStorage copy (guarded by a settings flag).
#[tauri::command]
pub fn ai_log_import_legacy(
    app: AppHandle,
    db: State<'_, Db>,
    local_storage_text: Option<String>,
) -> Result<u32, AppError> {
    let mut conn = lock(&db)?;
    if settings::get_all(&conn)?.get(settings::AI_LOG_MIGRATION_FLAG) == Some(&Value::Bool(true)) {
        return Ok(0);
    }
    let file_text = app
        .path()
        .app_local_data_dir()
        .ok()
        .and_then(|d| std::fs::read_to_string(d.join("ai-logs").join("ai-log.jsonl")).ok())
        .unwrap_or_default();
    let local = local_storage_text.unwrap_or_default();
    let imported = ai_log::import_legacy(&mut conn, &[&file_text, &local])?;
    settings::set(&conn, settings::AI_LOG_MIGRATION_FLAG, &Value::Bool(true))?;
    Ok(imported)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn export_path_rules() {
        let dir = tempfile::tempdir().unwrap();
        let good = dir.path().join("log.jsonl");
        assert!(checked_export_path(good.to_str().unwrap()).is_ok());
        assert!(checked_export_path(dir.path().join("log.txt").to_str().unwrap()).is_err());
        assert!(checked_export_path("relative.jsonl").is_err());
        assert!(checked_export_path(
            dir.path()
                .join("missing")
                .join("log.jsonl")
                .to_str()
                .unwrap()
        )
        .is_err());
        assert!(checked_export_path(dir.path().to_str().unwrap()).is_err());
    }
}

// ---- Hugging Face image generation ----

#[tauri::command]
pub fn hf_status() -> HfStatus {
    hf_image::status(&HfKeyringStore, hf_image::env_token())
}

#[tauri::command]
pub fn hf_set_token(token: String) -> Result<HfStatus, AppError> {
    hf_image::set_token(&HfKeyringStore, &token)?;
    Ok(hf_image::status(&HfKeyringStore, hf_image::env_token()))
}

#[tauri::command]
pub fn hf_clear_token() -> Result<HfStatus, AppError> {
    HfKeyringStore.clear()?;
    Ok(hf_image::status(&HfKeyringStore, hf_image::env_token()))
}

/// One image from the chosen backend (Hugging Face or Gemini). Cancel with `ai_cancel(requestId)`.
#[tauri::command]
pub async fn ai_generate_image(
    db: State<'_, Db>,
    ai: State<'_, AiState>,
    req: ImageGenerateRequest,
) -> Result<ImageGenerateResult, AppError> {
    hf_image::validate(&req)?;
    let (provider_name, model_label, secret) = match req.backend {
        ImageBackend::Huggingface => {
            let (t, _) = hf_image::resolve_token(&HfKeyringStore, hf_image::env_token())?
                .ok_or_else(|| {
                    AppError::new(
                        ErrorCode::NotConfigured,
                        "Add a Hugging Face access token in Settings to generate images.",
                    )
                })?;
            ("huggingface", hf_image::MODEL_LABEL, t)
        }
        ImageBackend::Gemini => {
            let (k, _) = secrets::resolve_gemini_key(&KeyringStore, secrets::env_gemini_key())?
                .ok_or_else(|| {
                    AppError::new(
                        ErrorCode::NotConfigured,
                        "Add a Gemini API key in Settings to generate images with Gemini.",
                    )
                })?;
            ("gemini", gemini_image::DEFAULT_MODEL, k)
        }
    };
    let cancel = ai.registry.register(&req.request_id)?;
    let result = tokio::select! {
        _ = cancel.cancelled() => Err(AppError::new(ErrorCode::Cancelled, "The image request was cancelled.")),
        r = async {
            match req.backend {
                ImageBackend::Huggingface => ai.hf_image.generate(&secret, &req).await,
                ImageBackend::Gemini => ai.clients.gemini.generate_image(&secret, gemini_image::DEFAULT_MODEL, &req).await,
            }
        } => r,
    };
    ai.registry.finish(&req.request_id);
    if let Ok(conn) = db.conn.lock() {
        let ts = now_iso();
        let _ = match &result {
            Ok(r) => ai_log::record(
                &conn,
                &ts,
                "room-image",
                provider_name,
                &r.model,
                Ok(&format!(
                    "image {} ({} bytes base64)",
                    r.mime,
                    r.data_base64.len()
                )),
            ),
            Err(e) => ai_log::record(
                &conn,
                &ts,
                "room-image",
                provider_name,
                model_label,
                Err(&e.message),
            ),
        };
    }
    result
}
