mod commands;
mod db;
mod error;
mod models;
mod services;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(commands::ai::AiState::production())
        .setup(|app| {
            let path = app.path().app_local_data_dir()?.join("floorplan-studio.db");
            match db::open(&path) {
                Ok(db) => {
                    // Best-effort one-shot migration of the legacy .env; never blocks startup.
                    if let Ok(dir) = app.path().app_config_dir() {
                        if let Ok(conn) = db.conn.lock() {
                            if let Err(e) = services::migration::migrate_legacy_env(
                                &dir.join(".env"),
                                &services::secrets::KeyringStore,
                                &conn,
                            ) {
                                eprintln!("[migration] legacy .env: {}", e.message);
                            }
                        }
                    }
                    app.manage(db);
                    app.manage(commands::StartupError(None));
                }
                Err(e) => {
                    // Never panic on DB failure: surface path + message to the UI.
                    app.manage(commands::StartupError(Some(format!(
                        "{} ({})",
                        e.message,
                        path.display()
                    ))));
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::startup_error,
            commands::settings_get_all,
            commands::settings_set,
            commands::settings_import_legacy,
            commands::secrets_status,
            commands::secrets_set_gemini_key,
            commands::secrets_clear_gemini_key,
            commands::projects_list,
            commands::project_get,
            commands::project_create,
            commands::project_save,
            commands::project_rename,
            commands::project_duplicate,
            commands::project_delete,
            commands::revisions_list,
            commands::revision_create,
            commands::revision_restore,
            commands::legacy_import_stair_library,
            commands::inspections_list,
            commands::inspection_save,
            commands::inspection_delete,
            commands::legacy_import_inspections,
            commands::ai::ai_generate,
            commands::ai::ai_cancel,
            commands::ai::ai_generate_image,
            commands::ai::hf_status,
            commands::ai::hf_set_token,
            commands::ai::hf_clear_token,
            commands::ai::ai_status,
            commands::ai::ai_list_models,
            commands::ai::ai_log_list,
            commands::ai::ai_log_record_error,
            commands::ai::ai_log_export,
            commands::ai::ai_log_import_legacy,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
