use crate::db::{self, Db};
use crate::error::{AppError, ErrorCode};
use crate::models::AppInfo;
use tauri::State;

pub struct StartupError(pub Option<String>);

#[tauri::command]
pub fn app_info(db: State<'_, Db>) -> Result<AppInfo, AppError> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| AppError::new(ErrorCode::Storage, "Database lock poisoned"))?;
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
