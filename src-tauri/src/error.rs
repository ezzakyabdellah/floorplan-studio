use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub enum ErrorCode {
    Validation,
    NotFound,
    Conflict,
    Storage,
    Io,
    Cancelled,
    NotConfigured,
    InvalidModel,
    RateLimited,
    ContentBlocked,
    ModelNotFound,
    UpstreamAuth,
    UpstreamUnavailable,
    Timeout,
    EmptyResponse,
    UpstreamError,
}

#[derive(Debug, Clone, Serialize, TS, thiserror::Error)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
#[error("{message}")]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub retry_after_seconds: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(type = "Record<string, unknown> | undefined")]
    pub details: Option<Value>,
}

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            retry_after_seconds: None,
            details: None,
        }
    }
}

impl From<rusqlite::Error> for AppError {
    fn from(e: rusqlite::Error) -> Self {
        Self::new(ErrorCode::Storage, e.to_string())
    }
}

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        Self::new(ErrorCode::Io, e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_expected_shape() {
        let v = serde_json::to_value(AppError::new(ErrorCode::NotFound, "missing")).unwrap();
        assert_eq!(
            v,
            serde_json::json!({ "code": "NOT_FOUND", "message": "missing" })
        );
    }

    #[test]
    fn serializes_optional_fields() {
        let mut e = AppError::new(ErrorCode::RateLimited, "slow down");
        e.retry_after_seconds = Some(7);
        let v = serde_json::to_value(e).unwrap();
        assert_eq!(v["retryAfterSeconds"], 7);
    }

    #[test]
    fn maps_foreign_errors() {
        let io: AppError = std::io::Error::other("x").into();
        assert_eq!(io.code, ErrorCode::Io);
        let db: AppError = rusqlite::Error::QueryReturnedNoRows.into();
        assert_eq!(db.code, ErrorCode::Storage);
    }
}
