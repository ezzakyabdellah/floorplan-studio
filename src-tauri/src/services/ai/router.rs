use super::gemini::{self, GeminiClient};
use super::ollama::{self, OllamaClient};
use super::{AiResult, AiStatus, Provider, ValidRequest, HARD_CEILING_MS};
use crate::error::{AppError, ErrorCode};
use serde_json::json;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;
use tokio_util::sync::CancellationToken;

pub struct Clients {
    pub gemini: GeminiClient,
    pub ollama: OllamaClient,
}

impl Clients {
    pub fn production() -> Self {
        Self {
            gemini: GeminiClient::new(gemini::DEFAULT_BASE_URL),
            ollama: OllamaClient::new(ollama::DEFAULT_BASE_URL),
        }
    }
}

#[derive(Debug, Clone)]
pub struct AiConfig {
    pub preference: String,
    pub gemini_model: String,
    pub gemini_fast_model: String,
    /// Empty = pick automatically from the installed models.
    pub ollama_model: String,
}

impl AiConfig {
    pub fn allowed_gemini_models(&self) -> Vec<String> {
        let mut v = vec![self.gemini_model.clone()];
        if self.gemini_fast_model != self.gemini_model {
            v.push(self.gemini_fast_model.clone());
        }
        v
    }
}

/// `auto` → Gemini when a key is configured, else Ollama. An explicit preference is honoured
/// even if that provider is unavailable, so the UI can show the real error.
pub fn resolve_provider(preference: &str, gemini_configured: bool) -> Provider {
    match preference {
        "gemini" => Provider::Gemini,
        "ollama" => Provider::Ollama,
        _ if gemini_configured => Provider::Gemini,
        _ => Provider::Ollama,
    }
}

/// Tracks in-flight requests so `ai_cancel(requestId)` can abort them.
#[derive(Default)]
pub struct Registry {
    inflight: Mutex<HashMap<String, CancellationToken>>,
}

impl Registry {
    pub fn register(&self, id: &str) -> Result<CancellationToken, AppError> {
        let mut map = self.inflight.lock().expect("registry lock");
        if map.contains_key(id) {
            return Err(AppError::new(
                ErrorCode::Conflict,
                "A request with this id is already running.",
            ));
        }
        let token = CancellationToken::new();
        map.insert(id.to_string(), token.clone());
        Ok(token)
    }

    /// Returns whether a request with that id was running.
    pub fn cancel(&self, id: &str) -> bool {
        match self.inflight.lock().expect("registry lock").get(id) {
            Some(t) => {
                t.cancel();
                true
            }
            None => false,
        }
    }

    pub fn finish(&self, id: &str) {
        self.inflight.lock().expect("registry lock").remove(id);
    }
}

fn cancelled() -> AppError {
    AppError::new(ErrorCode::Cancelled, "The AI request was cancelled.")
}

async fn guarded<F>(
    fut: F,
    cancel: &CancellationToken,
    limit: Duration,
    provider_name: &str,
) -> Result<AiResult, AppError>
where
    F: std::future::Future<Output = Result<AiResult, AppError>>,
{
    tokio::select! {
        _ = cancel.cancelled() => Err(cancelled()),
        r = tokio::time::timeout(limit, fut) => match r {
            Ok(inner) => inner,
            Err(_) => Err(AppError::new(ErrorCode::Timeout, format!("{provider_name} took too long to respond. Please retry."))),
        },
    }
}

fn limit(req: &ValidRequest, default_ms: u64) -> Duration {
    // The TS layer owns soft-timeout UX; without an explicit hard timeout only a safety ceiling applies.
    Duration::from_millis(req.timeout_ms.unwrap_or(default_ms).min(HARD_CEILING_MS))
}

fn is_schema_rejection(e: &AppError) -> bool {
    let rejected = e
        .details
        .as_ref()
        .and_then(|d| d.get("upstreamStatus"))
        .and_then(|v| v.as_u64())
        == Some(400);
    let m = e.message.to_ascii_lowercase();
    rejected
        && ["schema", "json", "payload", "invalid"]
            .iter()
            .any(|w| m.contains(w))
}

pub async fn execute(
    clients: &Clients,
    cfg: &AiConfig,
    provider: Provider,
    gemini_key: Option<&str>,
    req: &ValidRequest,
    cancel: &CancellationToken,
    on_chunk: &(dyn Fn(&str) + Send + Sync),
) -> Result<AiResult, AppError> {
    if cancel.is_cancelled() {
        return Err(cancelled());
    }
    match provider {
        Provider::Gemini => {
            let key = gemini_key.ok_or_else(|| {
                AppError::new(
                    ErrorCode::NotConfigured,
                    "The Gemini API key is missing. Add it in Settings and try again.",
                )
            })?;
            let allowed = cfg.allowed_gemini_models();
            let model = req
                .model
                .clone()
                .unwrap_or_else(|| cfg.gemini_model.clone());
            if !allowed.contains(&model) {
                return Err(AppError::new(
                    ErrorCode::InvalidModel,
                    format!(
                        "Model \"{model}\" is not allowed. Allowed models: {}.",
                        allowed.join(", ")
                    ),
                ));
            }
            let run = |r: &ValidRequest| {
                let model = model.clone();
                let r = r.clone();
                async move { clients.gemini.generate(key, &model, &r, on_chunk).await }
            };
            let time = limit(req, gemini::DEFAULT_TIMEOUT_MS);
            match guarded(run(req), cancel, time, "Gemini").await {
                Err(e)
                    if req
                        .response_json_schema
                        .as_ref()
                        .is_some_and(|s| !s.as_object().is_some_and(|o| o.is_empty()))
                        && is_schema_rejection(&e) =>
                {
                    // Some JSON Schema constructs are rejected by structured output; retry in plain JSON mode.
                    let mut plain = req.clone();
                    plain.response_json_schema = Some(json!({}));
                    guarded(run(&plain), cancel, time, "Gemini").await
                }
                other => other,
            }
        }
        Provider::Ollama => {
            let time = limit(req, ollama::DEFAULT_TIMEOUT_MS);
            let fut = async {
                let preferred = Some(cfg.ollama_model.as_str()).filter(|m| !m.is_empty());
                let model =
                    ollama::resolve_model(&clients.ollama, req.model.as_deref().or(preferred))
                        .await?;
                clients.ollama.generate(&model, req, on_chunk).await
            };
            guarded(fut, cancel, time, "Ollama").await
        }
    }
}

pub async fn status(
    clients: &Clients,
    cfg: &AiConfig,
    provider: Provider,
    gemini_configured: bool,
) -> AiStatus {
    match provider {
        Provider::Gemini => AiStatus {
            provider,
            online: gemini_configured,
            models: cfg.allowed_gemini_models(),
            base_url: Some("Gemini API".into()),
            error: None,
            missing_keys: (!gemini_configured).then(|| vec!["GEMINI_API_KEY".to_string()]),
        },
        Provider::Ollama => match clients.ollama.status_models().await {
            Ok(models) => AiStatus {
                provider,
                online: true,
                models: if models.is_empty() {
                    ollama::PREFERRED_MODELS
                        .iter()
                        .map(|s| s.to_string())
                        .collect()
                } else {
                    models
                },
                base_url: Some(clients.ollama.base_url.clone()),
                error: None,
                missing_keys: None,
            },
            Err(e) => AiStatus {
                provider,
                online: false,
                models: ollama::PREFERRED_MODELS
                    .iter()
                    .map(|s| s.to_string())
                    .collect(),
                base_url: Some(clients.ollama.base_url.clone()),
                error: Some(e.message),
                missing_keys: None,
            },
        },
    }
}

#[cfg(test)]
mod tests {
    use super::super::testutil::{serve, Script};
    use super::*;

    fn cfg() -> AiConfig {
        AiConfig {
            preference: "auto".into(),
            gemini_model: "g-main".into(),
            gemini_fast_model: "g-fast".into(),
            ollama_model: String::new(),
        }
    }

    fn req() -> ValidRequest {
        ValidRequest {
            operation: "op".into(),
            prompt: "hi".into(),
            system_instruction: None,
            model: None,
            temperature: None,
            max_output_tokens: None,
            response_json_schema: None,
            num_context: None,
            num_predict: None,
            timeout_ms: None,
        }
    }

    fn sse(text: &str) -> String {
        format!(
            "data: {}\n\n",
            json!({ "candidates": [{ "content": { "parts": [{ "text": text }] }, "finishReason": "STOP" }] })
        )
    }

    async fn clients(gemini: Vec<Script>, ollama: Vec<Script>) -> Clients {
        let g = serve(gemini).await;
        let o = serve(ollama).await;
        let mut c = Clients {
            gemini: GeminiClient::new(&g.base_url),
            ollama: OllamaClient::new(&o.base_url),
        };
        c.gemini.retry_delay = Duration::ZERO;
        c
    }

    #[test]
    fn provider_resolution_table() {
        assert_eq!(resolve_provider("auto", true), Provider::Gemini);
        assert_eq!(resolve_provider("auto", false), Provider::Ollama);
        assert_eq!(resolve_provider("gemini", false), Provider::Gemini);
        assert_eq!(resolve_provider("ollama", true), Provider::Ollama);
    }

    #[test]
    fn registry_cancels_and_rejects_duplicates() {
        let r = Registry::default();
        let t = r.register("a").unwrap();
        assert_eq!(r.register("a").unwrap_err().code, ErrorCode::Conflict);
        assert!(r.cancel("a"));
        assert!(t.is_cancelled());
        assert!(!r.cancel("zzz"));
        r.finish("a");
        assert!(r.register("a").is_ok());
    }

    #[tokio::test]
    async fn gemini_requires_key_and_allowlisted_model() {
        let c = clients(
            vec![Script::new(200, "text/event-stream", &[&sse("x")])],
            vec![Script::new(200, "application/json", &["{}"])],
        )
        .await;
        let t = CancellationToken::new();
        let e = execute(&c, &cfg(), Provider::Gemini, None, &req(), &t, &|_| {})
            .await
            .unwrap_err();
        assert_eq!(e.code, ErrorCode::NotConfigured);
        let mut r = req();
        r.model = Some("other-model".into());
        let e = execute(&c, &cfg(), Provider::Gemini, Some("k"), &r, &t, &|_| {})
            .await
            .unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidModel);
        assert_eq!(
            e.message,
            "Model \"other-model\" is not allowed. Allowed models: g-main, g-fast."
        );
        r.model = Some("g-fast".into());
        assert_eq!(
            execute(&c, &cfg(), Provider::Gemini, Some("k"), &r, &t, &|_| {})
                .await
                .unwrap()
                .text,
            "x"
        );
    }

    #[tokio::test]
    async fn ollama_picks_installed_model() {
        let tags = Script::new(
            200,
            "application/json",
            &[r#"{"models":[{"name":"mistral"}]}"#],
        );
        let c = clients(
            vec![Script::new(200, "text/event-stream", &[&sse("x")])],
            vec![tags],
        )
        .await;
        // The same scripted server answers /api/tags and /api/generate; generate sees JSON without a "response" field.
        let e = execute(
            &c,
            &cfg(),
            Provider::Ollama,
            None,
            &req(),
            &CancellationToken::new(),
            &|_| {},
        )
        .await
        .unwrap_err();
        assert_eq!(e.code, ErrorCode::EmptyResponse);
    }

    #[tokio::test]
    async fn ollama_uses_the_configured_model_without_listing() {
        let c = clients(
            vec![Script::new(200, "text/event-stream", &[&sse("x")])],
            vec![Script::new(404, "application/json", &["{}"])],
        )
        .await;
        let mut config = cfg();
        config.ollama_model = "custom:7b".into();
        let e = execute(
            &c,
            &config,
            Provider::Ollama,
            None,
            &req(),
            &CancellationToken::new(),
            &|_| {},
        )
        .await
        .unwrap_err();
        assert_eq!(e.code, ErrorCode::ModelNotFound);
        assert!(e.message.contains("custom:7b"), "{}", e.message);
    }

    #[tokio::test]
    async fn cancel_aborts_a_slow_stream() {
        let mut slow = Script::new(200, "text/event-stream", &[&sse("a")]);
        slow.chunks
            .insert(0, (Duration::from_secs(30), String::new()));
        let c = clients(
            vec![slow],
            vec![Script::new(200, "application/json", &["{}"])],
        )
        .await;
        let t = CancellationToken::new();
        let t2 = t.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(100)).await;
            t2.cancel();
        });
        let started = std::time::Instant::now();
        let e = execute(&c, &cfg(), Provider::Gemini, Some("k"), &req(), &t, &|_| {})
            .await
            .unwrap_err();
        assert_eq!(e.code, ErrorCode::Cancelled);
        assert!(started.elapsed() < Duration::from_secs(5));
        let pre = CancellationToken::new();
        pre.cancel();
        assert_eq!(
            execute(
                &c,
                &cfg(),
                Provider::Gemini,
                Some("k"),
                &req(),
                &pre,
                &|_| {}
            )
            .await
            .unwrap_err()
            .code,
            ErrorCode::Cancelled
        );
    }

    #[tokio::test]
    async fn hard_timeout_maps_to_timeout() {
        let mut slow = Script::new(200, "text/event-stream", &[&sse("a")]);
        slow.chunks
            .insert(0, (Duration::from_secs(30), String::new()));
        let c = clients(
            vec![slow],
            vec![Script::new(200, "application/json", &["{}"])],
        )
        .await;
        let mut r = req();
        r.timeout_ms = Some(150);
        let e = execute(
            &c,
            &cfg(),
            Provider::Gemini,
            Some("k"),
            &r,
            &CancellationToken::new(),
            &|_| {},
        )
        .await
        .unwrap_err();
        assert_eq!(e.code, ErrorCode::Timeout);
        assert_eq!(e.message, "Gemini took too long to respond. Please retry.");
    }

    #[tokio::test]
    async fn schema_rejection_falls_back_to_plain_json_mode() {
        let reject = Script::new(
            400,
            "application/json",
            &[r#"{"error":{"message":"Invalid JSON payload: unsupported schema keyword"}}"#],
        );
        let ok = Script::new(200, "text/event-stream", &[&sse("{\"a\":1}")]);
        let g = serve(vec![reject, ok]).await;
        let o = serve(vec![Script::new(200, "application/json", &["{}"])]).await;
        let c = Clients {
            gemini: GeminiClient::new(&g.base_url),
            ollama: OllamaClient::new(&o.base_url),
        };
        let mut r = req();
        r.response_json_schema = Some(json!({ "type": "object", "patternProperties": {} }));
        let result = execute(
            &c,
            &cfg(),
            Provider::Gemini,
            Some("k"),
            &r,
            &CancellationToken::new(),
            &|_| {},
        )
        .await
        .unwrap();
        assert_eq!(result.text, "{\"a\":1}");
        let sent = g.requests.lock().unwrap().clone();
        assert_eq!(sent.len(), 2);
        assert!(sent[0].contains("responseJsonSchema"));
        assert!(sent[1].contains("responseMimeType") && !sent[1].contains("responseJsonSchema"));
    }

    #[tokio::test]
    async fn status_reports_each_provider() {
        let c = clients(
            vec![Script::new(200, "text/event-stream", &[&sse("x")])],
            vec![Script::new(
                200,
                "application/json",
                &[r#"{"models":[{"name":"llama3.2"}]}"#],
            )],
        )
        .await;
        let g = status(&c, &cfg(), Provider::Gemini, false).await;
        assert!(!g.online);
        assert_eq!(g.missing_keys.unwrap(), vec!["GEMINI_API_KEY"]);
        assert_eq!(g.models, vec!["g-main", "g-fast"]);
        let o = status(&c, &cfg(), Provider::Ollama, false).await;
        assert!(o.online && o.models == vec!["llama3.2"]);
        let down = Clients {
            ollama: OllamaClient::new("http://127.0.0.1:1"),
            ..clients(
                vec![Script::new(200, "x", &[""])],
                vec![Script::new(200, "x", &[""])],
            )
            .await
        };
        let o = status(&down, &cfg(), Provider::Ollama, false).await;
        assert!(!o.online && o.error.is_some() && !o.models.is_empty());
    }
}
