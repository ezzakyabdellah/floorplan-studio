use crate::db::{self, Db};
use crate::error::{AppError, ErrorCode};
use crate::models::AppInfo;
use crate::services::secrets::{self, KeyStore, KeyringStore, SecretsStatus};
use crate::services::settings;
use serde_json::{Map, Value};
use std::collections::HashMap;
use tauri::State;

pub struct StartupError(pub Option<String>);

fn lock(db: &Db) -> Result<std::sync::MutexGuard<'_, rusqlite::Connection>, AppError> {
    db.conn.lock().map_err(|_| AppError::new(ErrorCode::Storage, "Database lock poisoned"))
}

#[tauri::command]
pub fn app_info(db: State<'_, Db>) -> Result<AppInfo, AppError> {
    let conn = lock(&db)?;
    Ok(AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        db_path: db.path.display().to_string(),
        schema_version: db::schema_version(&conn)?,
    })
}

/// Startup failure message (DB path + reason) if the DB could not be opened; the UI shows a fatal screen.
#[tauri::command]
pub fn startup_error(state: State<'_, StartupError>) -> Option<String> {
    state.0.clone()
}

#[tauri::command]
pub fn settings_get_all(db: State<'_, Db>) -> Result<Map<String, Value>, AppError> {
    let conn = lock(&db)?;
    settings::get_all(&conn)
}

#[tauri::command]
pub fn settings_set(db: State<'_, Db>, key: String, value: Value) -> Result<Map<String, Value>, AppError> {
    let conn = lock(&db)?;
    settings::set(&conn, &key, &value)
}

#[tauri::command]
pub fn settings_import_legacy(db: State<'_, Db>, prefs: HashMap<String, String>) -> Result<Map<String, Value>, AppError> {
    let conn = lock(&db)?;
    settings::import_legacy(&conn, &prefs)
}

#[tauri::command]
pub fn secrets_status() -> SecretsStatus {
    secrets::status(&KeyringStore, secrets::env_gemini_key())
}

#[tauri::command]
pub fn secrets_set_gemini_key(key: String) -> Result<SecretsStatus, AppError> {
    secrets::set_gemini_key(&KeyringStore, &key)?;
    Ok(secrets::status(&KeyringStore, secrets::env_gemini_key()))
}

#[tauri::command]
pub fn secrets_clear_gemini_key() -> Result<SecretsStatus, AppError> {
    KeyringStore.clear()?;
    Ok(secrets::status(&KeyringStore, secrets::env_gemini_key()))
}
