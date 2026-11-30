pub mod ai;

use crate::db::{self, Db};
use crate::error::{AppError, ErrorCode};
use crate::models::inspection::{InspectionRecord, InspectionSave};
use crate::models::project::{
    LegacyImportResult, Project, ProjectCreate, ProjectKind, ProjectSave, ProjectSummary, Revision,
};
use crate::models::AppInfo;
use crate::services::secrets::{self, KeyStore, KeyringStore, SecretsStatus};
use crate::services::{inspections, projects, settings};
use serde_json::{Map, Value};
use std::collections::HashMap;
use tauri::State;

pub struct StartupError(pub Option<String>);

fn lock(db: &Db) -> Result<std::sync::MutexGuard<'_, rusqlite::Connection>, AppError> {
    db.conn
        .lock()
        .map_err(|_| AppError::new(ErrorCode::Storage, "Database lock poisoned"))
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
pub fn settings_set(
    db: State<'_, Db>,
    key: String,
    value: Value,
) -> Result<Map<String, Value>, AppError> {
    let conn = lock(&db)?;
    settings::set(&conn, &key, &value)
}

#[tauri::command]
pub fn settings_import_legacy(
    db: State<'_, Db>,
    prefs: HashMap<String, String>,
) -> Result<Map<String, Value>, AppError> {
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

// ---- Projects & revisions ----

#[tauri::command]
pub fn projects_list(
    db: State<'_, Db>,
    kind: Option<ProjectKind>,
) -> Result<Vec<ProjectSummary>, AppError> {
    let conn = lock(&db)?;
    projects::list(&conn, kind)
}

#[tauri::command]
pub fn project_get(db: State<'_, Db>, id: String) -> Result<Project, AppError> {
    let conn = lock(&db)?;
    projects::get(&conn, &id)
}

#[tauri::command]
pub fn project_create(db: State<'_, Db>, input: ProjectCreate) -> Result<Project, AppError> {
    let conn = lock(&db)?;
    projects::create(&conn, input)
}

#[tauri::command]
pub fn project_save(db: State<'_, Db>, input: ProjectSave) -> Result<ProjectSummary, AppError> {
    let conn = lock(&db)?;
    projects::save(&conn, input)
}

#[tauri::command]
pub fn project_rename(
    db: State<'_, Db>,
    id: String,
    name: String,
) -> Result<ProjectSummary, AppError> {
    let conn = lock(&db)?;
    projects::rename(&conn, &id, &name)
}

#[tauri::command]
pub fn project_duplicate(
    db: State<'_, Db>,
    id: String,
    name: Option<String>,
) -> Result<Project, AppError> {
    let mut conn = lock(&db)?;
    projects::duplicate(&mut conn, &id, name)
}

#[tauri::command]
pub fn project_delete(db: State<'_, Db>, id: String) -> Result<(), AppError> {
    let conn = lock(&db)?;
    projects::delete(&conn, &id)
}

#[tauri::command]
pub fn revisions_list(db: State<'_, Db>, project_id: String) -> Result<Vec<Revision>, AppError> {
    let conn = lock(&db)?;
    projects::revisions_list(&conn, &project_id)
}

#[tauri::command]
pub fn revision_create(
    db: State<'_, Db>,
    project_id: String,
    label: String,
) -> Result<Revision, AppError> {
    let conn = lock(&db)?;
    projects::revision_create(&conn, &project_id, &label)
}

#[tauri::command]
pub fn revision_restore(db: State<'_, Db>, revision_id: String) -> Result<Project, AppError> {
    let conn = lock(&db)?;
    projects::revision_restore(&conn, &revision_id)
}

#[tauri::command]
pub fn legacy_import_stair_library(
    db: State<'_, Db>,
    raw: Value,
) -> Result<LegacyImportResult, AppError> {
    let mut conn = lock(&db)?;
    projects::legacy_import_stair_library(&mut conn, &raw)
}

// ---- Inspections ----

/// `project_id = None` lists the unlinked (legacy) records.
#[tauri::command]
pub fn inspections_list(
    db: State<'_, Db>,
    project_id: Option<String>,
) -> Result<Vec<InspectionRecord>, AppError> {
    let conn = lock(&db)?;
    inspections::list(&conn, project_id.as_deref())
}

#[tauri::command]
pub fn inspection_save(
    db: State<'_, Db>,
    input: InspectionSave,
) -> Result<InspectionRecord, AppError> {
    let conn = lock(&db)?;
    inspections::save(&conn, input)
}

#[tauri::command]
pub fn inspection_delete(db: State<'_, Db>, id: String) -> Result<(), AppError> {
    let conn = lock(&db)?;
    inspections::delete(&conn, &id)
}

#[tauri::command]
pub fn legacy_import_inspections(
    db: State<'_, Db>,
    raw: Value,
) -> Result<LegacyImportResult, AppError> {
    let mut conn = lock(&db)?;
    inspections::legacy_import(&mut conn, &raw)
}
