use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub enum InspectionAnswer {
    Unchecked,
    Pass,
    Fail,
    Na,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub enum InspectionOverall {
    Pass,
    Fail,
    Incomplete,
}

impl InspectionOverall {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pass => "pass",
            Self::Fail => "fail",
            Self::Incomplete => "incomplete",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "pass" => Some(Self::Pass),
            "fail" => Some(Self::Fail),
            "incomplete" => Some(Self::Incomplete),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct InspectionItem {
    pub id: String,
    pub label: String,
    pub citation: String,
    pub answer: InspectionAnswer,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct InspectionRecord {
    pub id: String,
    pub project_name: String,
    pub project_type: String,
    pub inspector: String,
    pub inspected_at: String,
    pub items: Vec<InspectionItem>,
    /// Always recomputed by the backend; a client-sent value is ignored.
    #[serde(default = "default_overall")]
    pub overall: InspectionOverall,
}

fn default_overall() -> InspectionOverall {
    InspectionOverall::Incomplete
}

#[derive(Debug, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct InspectionSave {
    pub project_id: String,
    pub record: InspectionRecord,
}
