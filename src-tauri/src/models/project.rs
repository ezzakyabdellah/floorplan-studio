use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub enum ProjectKind {
    Floorplan,
    Stair,
}

impl ProjectKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ProjectKind::Floorplan => "floorplan",
            ProjectKind::Stair => "stair",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "floorplan" => Some(Self::Floorplan),
            "stair" => Some(Self::Stair),
            _ => None,
        }
    }
    pub fn default_name(self) -> &'static str {
        match self {
            ProjectKind::Floorplan => "Untitled Floor Plan",
            ProjectKind::Stair => "Untitled project",
        }
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct ProjectSummary {
    pub id: String,
    pub kind: ProjectKind,
    pub name: String,
    pub created_at: String,
    pub updated_at: String,
    pub revision_count: u32,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct Project {
    #[serde(flatten)]
    pub summary: ProjectSummary,
    #[ts(type = "unknown")]
    pub doc: Value,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct Revision {
    pub id: String,
    pub project_id: String,
    pub label: String,
    pub saved_at: String,
    #[ts(type = "unknown")]
    pub doc: Value,
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct ProjectCreate {
    pub kind: ProjectKind,
    pub name: String,
    #[ts(type = "unknown")]
    pub doc: Value,
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct ProjectSave {
    pub id: String,
    #[ts(type = "unknown")]
    pub doc: Value,
    pub expected_updated_at: String,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct LegacyImportResult {
    pub imported: u32,
    pub skipped: u32,
}
