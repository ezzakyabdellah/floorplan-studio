//! Provider-agnostic text/JSON generation over Gemini and Ollama. All network I/O for AI lives here.
pub mod gemini;
pub mod gemini_image;
pub mod hf_image;
pub mod lines;
pub mod ollama;
pub mod router;
#[cfg(test)]
pub mod testutil;

use crate::error::{AppError, ErrorCode};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

pub const MAX_PROMPT_LENGTH: usize = 20_000;
pub const MAX_SYSTEM_INSTRUCTION_LENGTH: usize = 8_000;
pub const MAX_OUTPUT_TOKENS: u32 = 32_768;
pub const MAX_TEMPERATURE: f64 = 2.0;
/// Safety ceiling when the caller supplies no hard timeout (the TS layer owns soft-timeout UX).
pub const HARD_CEILING_MS: u64 = 600_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub enum Provider {
    Gemini,
    Ollama,
}

impl Provider {
    pub fn as_str(self) -> &'static str {
        match self {
            Provider::Gemini => "gemini",
            Provider::Ollama => "ollama",
        }
    }
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct AiGenerateRequest {
    pub request_id: String,
    pub operation: String,
    pub prompt: String,
    pub system_instruction: Option<String>,
    pub model: Option<String>,
    pub temperature: Option<f64>,
    pub max_output_tokens: Option<u32>,
    #[ts(type = "unknown")]
    pub response_json_schema: Option<Value>,
    pub num_context: Option<u32>,
    pub num_predict: Option<u32>,
    pub timeout_ms: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct Usage {
    pub prompt_tokens: Option<u32>,
    pub candidate_tokens: Option<u32>,
    pub total_tokens: Option<u32>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct AiResult {
    pub text: String,
    pub provider: Provider,
    pub model: String,
    pub finish_reason: Option<String>,
    pub usage: Option<Usage>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct AiStatus {
    pub provider: Provider,
    pub online: bool,
    pub models: Vec<String>,
    pub base_url: Option<String>,
    pub error: Option<String>,
    pub missing_keys: Option<Vec<String>>,
}

/// A request after validation: trimmed text, blank system instruction removed.
#[derive(Debug, Clone)]
pub struct ValidRequest {
    pub operation: String,
    pub prompt: String,
    pub system_instruction: Option<String>,
    pub model: Option<String>,
    pub temperature: Option<f64>,
    pub max_output_tokens: Option<u32>,
    pub response_json_schema: Option<Value>,
    pub num_context: Option<u32>,
    pub num_predict: Option<u32>,
    pub timeout_ms: Option<u64>,
}

fn invalid(message: impl Into<String>) -> AppError {
    AppError::new(ErrorCode::Validation, message)
}

fn model_name_ok(m: &str) -> bool {
    // ^[a-z0-9][a-z0-9._-]{1,80}$ (case-insensitive; Ollama tags may also contain ':' and '/')
    let b = m.as_bytes();
    (2..=81).contains(&b.len())
        && b[0].is_ascii_alphanumeric()
        && b[1..]
            .iter()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-' | b':' | b'/'))
}

pub fn validate(req: AiGenerateRequest) -> Result<ValidRequest, AppError> {
    if req.request_id.trim().is_empty() {
        return Err(invalid("requestId cannot be empty."));
    }
    let prompt = req.prompt.trim().to_string();
    if prompt.is_empty() {
        return Err(invalid("prompt cannot be empty."));
    }
    if prompt.chars().count() > MAX_PROMPT_LENGTH {
        return Err(invalid("prompt cannot exceed 20,000 characters."));
    }
    let system_instruction = req.system_instruction.map(|s| s.trim().to_string());
    if let Some(s) = &system_instruction {
        if s.chars().count() > MAX_SYSTEM_INSTRUCTION_LENGTH {
            return Err(invalid("systemInstruction cannot exceed 8,000 characters."));
        }
    }
    let system_instruction = system_instruction.filter(|s| !s.is_empty());

    let model = match req.model {
        Some(m) => {
            let m = m.trim().to_string();
            if m.is_empty() {
                return Err(invalid("model must be a non-empty string."));
            }
            if !model_name_ok(&m) {
                return Err(invalid("model contains unsupported characters."));
            }
            Some(m)
        }
        None => None,
    };
    if let Some(t) = req.temperature {
        if !t.is_finite() || !(0.0..=MAX_TEMPERATURE).contains(&t) {
            return Err(invalid("temperature must be a number between 0 and 2."));
        }
    }
    if let Some(n) = req.max_output_tokens {
        if !(1..=MAX_OUTPUT_TOKENS).contains(&n) {
            return Err(invalid(
                "maxOutputTokens must be an integer between 1 and 32768.",
            ));
        }
    }
    if let Some(s) = &req.response_json_schema {
        if !s.is_object() {
            return Err(invalid("responseJsonSchema must be a JSON object."));
        }
    }
    Ok(ValidRequest {
        operation: req.operation.trim().to_string(),
        prompt,
        system_instruction,
        model,
        temperature: req.temperature,
        max_output_tokens: req.max_output_tokens,
        response_json_schema: req.response_json_schema,
        num_context: req.num_context,
        num_predict: req.num_predict,
        timeout_ms: req.timeout_ms,
    })
}

/// Collapses whitespace and shortens upstream text for user-facing messages.
pub fn truncate(value: &str, max: usize) -> String {
    let collapsed = value.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.chars().count() > max {
        format!("{}…", collapsed.chars().take(max).collect::<String>())
    } else {
        collapsed
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn req(v: Value) -> Result<AiGenerateRequest, serde_json::Error> {
        let mut base = json!({ "requestId": "r1", "operation": "op", "prompt": "hi" });
        base.as_object_mut()
            .unwrap()
            .extend(v.as_object().unwrap().clone());
        serde_json::from_value(base)
    }

    fn check(v: Value) -> Result<ValidRequest, AppError> {
        validate(req(v).unwrap())
    }

    #[test]
    fn rejects_unknown_fields() {
        assert!(req(json!({ "bogus": 1 })).is_err());
    }

    #[test]
    fn trims_prompt_and_drops_blank_system_instruction() {
        let v = check(json!({ "prompt": "  hello  ", "systemInstruction": "   " })).unwrap();
        assert_eq!(v.prompt, "hello");
        assert!(v.system_instruction.is_none());
    }

    #[test]
    fn validation_table() {
        let long = "x".repeat(20_001);
        let long_sys = "x".repeat(8_001);
        let cases = [
            (json!({ "prompt": "  " }), "prompt cannot be empty."),
            (
                json!({ "prompt": long }),
                "prompt cannot exceed 20,000 characters.",
            ),
            (
                json!({ "systemInstruction": long_sys }),
                "systemInstruction cannot exceed 8,000 characters.",
            ),
            (
                json!({ "model": "Bad Model!" }),
                "model contains unsupported characters.",
            ),
            (
                json!({ "model": "  " }),
                "model must be a non-empty string.",
            ),
            (
                json!({ "temperature": 2.5 }),
                "temperature must be a number between 0 and 2.",
            ),
            (
                json!({ "temperature": -0.1 }),
                "temperature must be a number between 0 and 2.",
            ),
            (
                json!({ "maxOutputTokens": 0 }),
                "maxOutputTokens must be an integer between 1 and 32768.",
            ),
            (
                json!({ "maxOutputTokens": 40000 }),
                "maxOutputTokens must be an integer between 1 and 32768.",
            ),
            (
                json!({ "responseJsonSchema": "nope" }),
                "responseJsonSchema must be a JSON object.",
            ),
        ];
        for (input, message) in cases {
            let e = check(input.clone()).unwrap_err();
            assert_eq!(e.code, ErrorCode::Validation, "{input}");
            assert_eq!(e.message, message, "{input}");
        }
    }

    #[test]
    fn accepts_boundaries() {
        let v = check(json!({ "temperature": 2, "maxOutputTokens": 32768, "model": "llama3.2", "responseJsonSchema": {} })).unwrap();
        assert_eq!(v.model.as_deref(), Some("llama3.2"));
        assert!(check(json!({ "model": "qwen2.5:7b" })).is_ok());
    }

    #[test]
    fn truncate_collapses_whitespace() {
        assert_eq!(truncate("a \n  b", 10), "a b");
        assert_eq!(truncate("abcdef", 3), "abc…");
    }
}
