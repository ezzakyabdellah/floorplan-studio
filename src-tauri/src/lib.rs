mod commands;
mod db;
mod error;
mod models;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let path = app.path().app_local_data_dir()?.join("floorplan-studio.db");
            match db::open(&path) {
                Ok(db) => {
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
        .invoke_handler(tauri::generate_handler![commands::app_info, commands::startup_error])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
