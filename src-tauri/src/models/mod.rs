pub mod inspection;
pub mod project;

use serde::Serialize;
use ts_rs::TS;

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct AppInfo {
    pub version: String,
    pub db_path: String,
    pub schema_version: u32,
}
