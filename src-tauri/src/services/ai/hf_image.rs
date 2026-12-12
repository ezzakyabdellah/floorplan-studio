//! Image generation with Z-Image-Turbo through the public `mcp-tools/Z-Image-Turbo` Hugging Face Space (Gradio API,
//! ZeroGPU). Any valid HF token works and gives the account's GPU quota; no paid provider is involved.
//! The token lives in the keyring or `HF_TOKEN` and never leaves Rust.
use super::truncate;
use crate::error::{AppError, ErrorCode};
use crate::services::secrets::{is_real_key, KeyStore};
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;
use ts_rs::TS;

pub const DEFAULT_BASE_URL: &str = "https://mcp-tools-z-image-turbo.hf.space";
/// `<provider>/<provider model id>`, from the model's `inferenceProviderMapping` on the Hub.
pub const MODEL_LABEL: &str = "Z-Image-Turbo (HF Space)";
pub const DEFAULT_TIMEOUT_MS: u64 = 120_000;
pub const MAX_PROMPT_LENGTH: usize = 4_000;
pub const MIN_SIDE: u32 = 256;
pub const MAX_SIDE: u32 = 1536;
const MAX_IMAGE_BYTES: usize = 25 * 1024 * 1024;

pub const ACCOUNT: &str = "huggingface_token";

pub struct HfKeyringStore;

fn unavailable(e: keyring::Error) -> AppError {
    AppError::new(
        ErrorCode::NotConfigured,
        format!("The system keyring is unavailable ({e}). Set the HF_TOKEN environment variable instead."),
    )
}

impl HfKeyringStore {
    fn entry() -> Result<keyring::Entry, AppError> {
        keyring::Entry::new(crate::services::secrets::SERVICE, ACCOUNT).map_err(unavailable)
    }
}

impl KeyStore for HfKeyringStore {
    fn get(&self) -> Result<Option<String>, AppError> {
        match Self::entry()?.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(unavailable(e)),
        }
    }
    fn set(&self, value: &str) -> Result<(), AppError> {
        Self::entry()?.set_password(value).map_err(unavailable)
    }
    fn clear(&self) -> Result<(), AppError> {
        match Self::entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(unavailable(e)),
        }
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct HfStatus {
    pub configured: bool,
    /// "env", "keyring" or "none".
    pub source: String,
    pub model: String,
}

/// env `HF_TOKEN` wins over the keyring. A keyring failure only hides the stored token.
pub fn resolve_token(
    store: &dyn KeyStore,
    env_value: Option<String>,
) -> Result<Option<(String, &'static str)>, AppError> {
    if let Some(v) = env_value.filter(|v| is_real_key(v)) {
        return Ok(Some((v.trim().to_string(), "env")));
    }
    Ok(store
        .get()?
        .filter(|v| is_real_key(v))
        .map(|v| (v, "keyring")))
}

pub fn status(store: &dyn KeyStore, env_value: Option<String>) -> HfStatus {
    let (configured, source) = match resolve_token(store, env_value) {
        Ok(Some((_, s))) => (true, s),
        _ => (false, "none"),
    };
    HfStatus {
        configured,
        source: source.to_string(),
        model: MODEL_LABEL.to_string(),
    }
}

pub fn set_token(store: &dyn KeyStore, token: &str) -> Result<(), AppError> {
    if !is_real_key(token) || !token.trim().starts_with("hf_") {
        return Err(AppError::new(
            ErrorCode::Validation,
            "Enter a valid Hugging Face access token (it starts with hf_).",
        ));
    }
    store.set(token.trim())
}

pub fn env_token() -> Option<String> {
    std::env::var("HF_TOKEN").ok()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub enum ImageBackend {
    Huggingface,
    Gemini,
}

pub const MAX_REFERENCES: usize = 3;
pub const MAX_REFERENCE_B64: usize = 8 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct ImageGenerateRequest {
    pub request_id: String,
    pub backend: ImageBackend,
    pub prompt: String,
    /// Base64 PNG reference images. Only the Gemini backend uses them.
    #[serde(default)]
    pub references: Vec<String>,
    pub width: u32,
    pub height: u32,
    pub timeout_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct ImageGenerateResult {
    pub data_base64: String,
    pub mime: String,
    pub model: String,
}

pub fn validate(req: &ImageGenerateRequest) -> Result<(), AppError> {
    let bad = |m: &str| Err(AppError::new(ErrorCode::Validation, m.to_string()));
    if req.request_id.trim().is_empty() {
        return bad("An image request needs an id.");
    }
    if req.prompt.trim().is_empty() || req.prompt.chars().count() > MAX_PROMPT_LENGTH {
        return bad(&format!(
            "The image prompt must be 1 to {MAX_PROMPT_LENGTH} characters."
        ));
    }
    if req.references.len() > MAX_REFERENCES
        || req.references.iter().any(|r| r.len() > MAX_REFERENCE_B64)
    {
        return bad("Too many or too large reference images.");
    }
    if !(MIN_SIDE..=MAX_SIDE).contains(&req.width) || !(MIN_SIDE..=MAX_SIDE).contains(&req.height) {
        return bad(&format!(
            "Image sides must be {MIN_SIDE} to {MAX_SIDE} pixels."
        ));
    }
    Ok(())
}

/// The Space only accepts these exact resolution strings.
const RESOLUTIONS: [(&str, f64); 9] = [
    ("1024x1024 ( 1:1 )", 1.0),
    ("1152x896 ( 9:7 )", 9.0 / 7.0),
    ("896x1152 ( 7:9 )", 7.0 / 9.0),
    ("1152x864 ( 4:3 )", 4.0 / 3.0),
    ("864x1152 ( 3:4 )", 3.0 / 4.0),
    ("1248x832 ( 3:2 )", 1.5),
    ("832x1248 ( 2:3 )", 2.0 / 3.0),
    ("1280x720 ( 16:9 )", 16.0 / 9.0),
    ("720x1280 ( 9:16 )", 9.0 / 16.0),
];

pub fn resolution_for(width: u32, height: u32) -> &'static str {
    let r = width as f64 / height.max(1) as f64;
    RESOLUTIONS
        .iter()
        .min_by(|a, b| (a.1 - r).abs().total_cmp(&(b.1 - r).abs()))
        .map(|x| x.0)
        .unwrap_or("1024x1024 ( 1:1 )")
}

/// Positional `/generate` arguments: prompt, resolution, seed, steps, shift, random_seed.
pub fn build_body(prompt: &str, width: u32, height: u32) -> Value {
    json!({ "data": [prompt, resolution_for(width, height), 42, 8, 3, true] })
}

/// First `url` string anywhere in the result (the gallery item), depth-first.
fn find_url(v: &Value) -> Option<String> {
    match v {
        Value::Object(m) => m
            .get("url")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| m.values().find_map(find_url)),
        Value::Array(a) => a.iter().find_map(find_url),
        _ => None,
    }
}

/// Reads the Gradio event stream: `event: complete` carries the result, `event: error` a message.
pub fn parse_event_stream(stream: &str) -> Result<String, AppError> {
    let mut event = "";
    for line in stream.lines() {
        if let Some(e) = line.strip_prefix("event:") {
            event = e.trim();
        } else if let Some(data) = line.strip_prefix("data:") {
            let data = data.trim();
            match event {
                "complete" => {
                    let v: Value = serde_json::from_str(data).map_err(|_| {
                        AppError::new(
                            ErrorCode::UpstreamError,
                            "The image service returned an unreadable result.",
                        )
                    })?;
                    let url = find_url(&v).ok_or_else(|| {
                        AppError::new(
                            ErrorCode::EmptyResponse,
                            "The image service returned no image.",
                        )
                    })?;
                    return Ok(url);
                }
                "error" => return Err(map_space_error(data)),
                _ => {}
            }
        }
    }
    Err(AppError::new(
        ErrorCode::EmptyResponse,
        "The image service ended without an image.",
    ))
}

fn map_space_error(message: &str) -> AppError {
    let m = message.trim_matches('"');
    let lower = m.to_ascii_lowercase();
    if lower.contains("quota")
        || lower.contains("zerogpu")
        || lower.contains("gpu") && lower.contains("exceed")
    {
        AppError::new(
            ErrorCode::RateLimited,
            format!(
                "Your Hugging Face GPU quota is used up for now: {}",
                truncate(m, 240)
            ),
        )
    } else if m == "null" || m.is_empty() {
        AppError::new(
            ErrorCode::UpstreamError,
            "The image Space reported an error. It may be busy or restarting; retry shortly.",
        )
    } else {
        AppError::new(
            ErrorCode::UpstreamError,
            format!("The image Space reported an error: {}", truncate(m, 240)),
        )
    }
}

/// Only Hugging Face Space hosts are fetched, so a response can never point the app at an arbitrary server.
pub fn is_space_url(url: &str) -> bool {
    url.strip_prefix("https://")
        .and_then(|r| r.split('/').next())
        .is_some_and(|host| host.ends_with(".hf.space") && !host.contains('@'))
}

pub fn map_http_error(status: u16, body: &str) -> AppError {
    let detail = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| {
            v.get("error")
                .and_then(|e| {
                    e.as_str()
                        .map(str::to_string)
                        .or_else(|| e.get("message").and_then(Value::as_str).map(str::to_string))
                })
                .or_else(|| v.get("detail").and_then(Value::as_str).map(str::to_string))
        })
        .unwrap_or_else(|| body.to_string());
    let detail = truncate(&detail, 300);
    match status {
        401 | 403 => AppError::new(
            ErrorCode::UpstreamAuth,
            format!("Hugging Face rejected the access token (HTTP {status}: {detail}). Save a valid token in Settings."),
        ),
        402 => AppError::new(ErrorCode::RateLimited, "Hugging Face inference credits are used up. Add credits or wait for the monthly reset."),
        404 => AppError::new(ErrorCode::ModelNotFound, format!("The image model route was not found: {detail}")),
        429 => AppError::new(ErrorCode::RateLimited, "Hugging Face rate limit reached. Wait a moment before trying again."),
        408 | 504 => AppError::new(ErrorCode::Timeout, "The image service took too long to respond. Please retry."),
        400 | 422 => AppError::new(ErrorCode::Validation, format!("The image service rejected the request: {detail}")),
        s if s >= 500 => AppError::new(ErrorCode::UpstreamUnavailable, "The image service is temporarily unavailable. Please retry shortly."),
        _ => AppError::new(ErrorCode::UpstreamError, format!("Image request failed: {detail}")),
    }
}

fn transport(e: reqwest::Error) -> AppError {
    if e.is_timeout() {
        AppError::new(
            ErrorCode::Timeout,
            "The image service took too long to respond. Please retry.",
        )
    } else {
        AppError::new(
            ErrorCode::UpstreamUnavailable,
            format!(
                "Could not reach Hugging Face: {}",
                truncate(&e.without_url().to_string(), 300)
            ),
        )
    }
}

pub struct HfImageClient {
    pub base_url: String,
    pub http: reqwest::Client,
}

impl HfImageClient {
    pub fn new(base_url: &str) -> Self {
        Self {
            base_url: base_url.trim_end_matches('/').to_string(),
            http: reqwest::Client::new(),
        }
    }

    /// One image: queue a call, wait for its event stream, download the file. The token goes only to the Space.
    pub async fn generate(
        &self,
        token: &str,
        req: &ImageGenerateRequest,
    ) -> Result<ImageGenerateResult, AppError> {
        let timeout =
            Duration::from_millis(req.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS).min(600_000));
        let queued = self
            .http
            .post(format!("{}/gradio_api/call/generate", self.base_url))
            .bearer_auth(token)
            .timeout(timeout)
            .json(&build_body(&req.prompt, req.width, req.height))
            .send()
            .await
            .map_err(transport)?;
        let status = queued.status().as_u16();
        if !queued.status().is_success() {
            return Err(map_http_error(
                status,
                &queued.text().await.unwrap_or_default(),
            ));
        }
        let queued: Value = queued.json().await.map_err(|_| {
            AppError::new(
                ErrorCode::UpstreamError,
                "The image service returned an unreadable response.",
            )
        })?;
        let event_id = queued
            .get("event_id")
            .and_then(Value::as_str)
            .filter(|id| {
                id.chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
            })
            .ok_or_else(|| {
                AppError::new(
                    ErrorCode::UpstreamError,
                    "The image service did not accept the request.",
                )
            })?;

        let stream = self
            .http
            .get(format!(
                "{}/gradio_api/call/generate/{}",
                self.base_url, event_id
            ))
            .bearer_auth(token)
            .timeout(timeout)
            .send()
            .await
            .map_err(transport)?;
        let status = stream.status().as_u16();
        let text = stream.text().await.map_err(transport)?;
        if !(200..300).contains(&status) {
            return Err(map_http_error(status, &text));
        }
        let url = parse_event_stream(&text)?;
        if !is_space_url(&url) {
            return Err(AppError::new(
                ErrorCode::UpstreamError,
                "The image service returned an unexpected image location.",
            ));
        }
        // The file is public; the token is not sent with the download.
        let file = self
            .http
            .get(&url)
            .timeout(timeout)
            .send()
            .await
            .map_err(transport)?;
        if !file.status().is_success() {
            return Err(map_http_error(file.status().as_u16(), ""));
        }
        let mime = file
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("image/webp")
            .to_string();
        let bytes = file.bytes().await.map_err(transport)?.to_vec();
        if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
            return Err(AppError::new(
                ErrorCode::UpstreamError,
                "The image service returned an unusable image.",
            ));
        }
        Ok(ImageGenerateResult {
            data_base64: base64::engine::general_purpose::STANDARD.encode(bytes),
            mime,
            model: MODEL_LABEL.to_string(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::secrets::tests::MemStore;

    fn req(w: u32, h: u32) -> ImageGenerateRequest {
        ImageGenerateRequest {
            request_id: "r".into(),
            backend: ImageBackend::Huggingface,
            references: vec![],
            prompt: "a room".into(),
            width: w,
            height: h,
            timeout_ms: None,
        }
    }

    #[test]
    fn picks_the_nearest_supported_resolution() {
        assert_eq!(resolution_for(1024, 768), "1152x864 ( 4:3 )");
        assert_eq!(resolution_for(1024, 1024), "1024x1024 ( 1:1 )");
        assert_eq!(resolution_for(1024, 576), "1280x720 ( 16:9 )");
        let b = build_body("p", 1024, 768);
        assert_eq!(b["data"][0], "p");
        assert_eq!(b["data"][1], "1152x864 ( 4:3 )");
        assert_eq!(b["data"][5], true);
    }

    #[test]
    fn validation_bounds() {
        assert!(validate(&req(1024, 768)).is_ok());
        assert!(validate(&req(100, 768)).is_err());
        assert!(validate(&req(1024, 4000)).is_err());
        let mut r = req(1024, 768);
        r.prompt = "  ".into();
        assert!(validate(&r).is_err());
    }

    #[test]
    fn reads_the_gradio_event_stream() {
        let ok = "event: generating\ndata: null\n\nevent: complete\ndata: [[{\"image\":{\"url\":\"https://x.hf.space/gradio_api/file=/tmp/a.webp\"},\"caption\":null}],\"503012\",503012]\n";
        assert_eq!(
            parse_event_stream(ok).unwrap(),
            "https://x.hf.space/gradio_api/file=/tmp/a.webp"
        );
        let quota = "event: error\ndata: \"You have exceeded your GPU quota (60s requested vs. 30s left).\"\n";
        assert_eq!(
            parse_event_stream(quota).unwrap_err().code,
            ErrorCode::RateLimited
        );
        assert_eq!(
            parse_event_stream("event: error\ndata: null\n")
                .unwrap_err()
                .code,
            ErrorCode::UpstreamError
        );
        assert_eq!(
            parse_event_stream("").unwrap_err().code,
            ErrorCode::EmptyResponse
        );
        assert_eq!(
            parse_event_stream("event: complete\ndata: [[]]\n")
                .unwrap_err()
                .code,
            ErrorCode::EmptyResponse
        );
    }

    #[test]
    fn only_space_hosts_are_downloaded() {
        assert!(is_space_url(
            "https://mcp-tools-z-image-turbo.hf.space/gradio_api/file=/a.webp"
        ));
        assert!(!is_space_url("https://evil.example.com/a.webp"));
        assert!(!is_space_url("https://x.hf.space.evil.com/a.webp"));
        assert!(!is_space_url("http://x.hf.space/a.webp"));
        assert!(!is_space_url("https://user@evil.com/.hf.space"));
    }

    #[test]
    fn maps_errors() {
        assert_eq!(map_http_error(401, "").code, ErrorCode::UpstreamAuth);
        assert_eq!(map_http_error(429, "").code, ErrorCode::RateLimited);
        assert_eq!(map_http_error(503, "").code, ErrorCode::UpstreamUnavailable);
        assert!(map_http_error(422, r#"{"error":"bad size"}"#)
            .message
            .contains("bad size"));
    }

    #[test]
    fn token_precedence_and_validation() {
        let s = MemStore::default();
        assert!(!status(&s, None).configured);
        assert_eq!(
            set_token(&s, "nope").unwrap_err().code,
            ErrorCode::Validation
        );
        set_token(&s, " hf_abc ").unwrap();
        assert_eq!(status(&s, None).source, "keyring");
        assert_eq!(status(&s, Some("hf_env".into())).source, "env");
        let json = serde_json::to_string(&status(&s, None)).unwrap();
        assert!(!json.contains("hf_abc"));
    }
}
