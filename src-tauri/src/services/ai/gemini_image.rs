//! Image generation with a Gemini image model. Reference images go in as inline parts, so the layout
//! reference can condition the picture. The API key goes only in a header.
use super::gemini::{map_http_error, GeminiClient};
use super::hf_image::{ImageGenerateRequest, ImageGenerateResult, DEFAULT_TIMEOUT_MS};
use super::truncate;
use crate::error::{AppError, ErrorCode};
use serde_json::{json, Value};
use std::time::Duration;

pub const DEFAULT_MODEL: &str = "gemini-2.5-flash-image";

/// Closest supported aspect ratio for the requested size.
pub fn aspect_ratio(width: u32, height: u32) -> &'static str {
    const RATIOS: [(&str, f64); 7] = [
        ("1:1", 1.0),
        ("4:3", 4.0 / 3.0),
        ("3:4", 3.0 / 4.0),
        ("3:2", 1.5),
        ("2:3", 2.0 / 3.0),
        ("16:9", 16.0 / 9.0),
        ("9:16", 9.0 / 16.0),
    ];
    let r = width as f64 / height.max(1) as f64;
    RATIOS
        .iter()
        .min_by(|a, b| (a.1 - r).abs().total_cmp(&(b.1 - r).abs()))
        .map(|x| x.0)
        .unwrap_or("1:1")
}

pub fn build_body(req: &ImageGenerateRequest) -> Value {
    let mut parts = vec![json!({ "text": req.prompt })];
    for r in &req.references {
        parts.push(json!({ "inlineData": { "mimeType": "image/png", "data": r } }));
    }
    json!({
        "contents": [{ "role": "user", "parts": parts }],
        "generationConfig": {
            "responseModalities": ["IMAGE"],
            "imageConfig": { "aspectRatio": aspect_ratio(req.width, req.height) },
        },
    })
}

/// Returns (base64 data, mime) of the first image part, or a clear error for blocked or text-only replies.
pub fn parse_response(body: &Value) -> Result<(String, String), AppError> {
    if let Some(reason) = body
        .pointer("/promptFeedback/blockReason")
        .and_then(Value::as_str)
    {
        return Err(AppError::new(
            ErrorCode::ContentBlocked,
            format!("Gemini blocked the image prompt ({reason}). Adjust the style text and retry."),
        ));
    }
    let candidate = body.pointer("/candidates/0");
    if let Some(parts) = candidate
        .and_then(|c| c.pointer("/content/parts"))
        .and_then(Value::as_array)
    {
        for p in parts {
            let inline = p.get("inlineData").or_else(|| p.get("inline_data"));
            if let Some(data) = inline.and_then(|i| i.get("data")).and_then(Value::as_str) {
                let mime = inline
                    .and_then(|i| i.get("mimeType").or_else(|| i.get("mime_type")))
                    .and_then(Value::as_str)
                    .unwrap_or("image/png");
                return Ok((data.to_string(), mime.to_string()));
            }
        }
    }
    let finish = candidate
        .and_then(|c| c.get("finishReason"))
        .and_then(Value::as_str)
        .unwrap_or("");
    if matches!(
        finish,
        "SAFETY" | "IMAGE_SAFETY" | "PROHIBITED_CONTENT" | "BLOCKLIST"
    ) {
        return Err(AppError::new(
            ErrorCode::ContentBlocked,
            "Gemini declined to generate this image for safety reasons.",
        ));
    }
    Err(AppError::new(
        ErrorCode::EmptyResponse,
        "Gemini returned no image.",
    ))
}

/// Quota failures on image models usually mean "no image quota on this plan", not a short wait, so the
/// API's own message is shown instead of a generic "retry in N seconds".
pub fn map_image_error(status: u16, body: &str) -> AppError {
    let mut e = map_http_error(status, body);
    if status == 429 {
        let detail = serde_json::from_str::<Value>(body)
            .ok()
            .and_then(|v| {
                v.pointer("/error/message")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
            .unwrap_or_default();
        let lower = detail.to_ascii_lowercase();
        if lower.contains("limit: 0") {
            e.message = format!(
                "Gemini has no image-generation quota on this API key's plan ({}). Enable billing for the key, or use Hugging Face.",
                truncate(&detail, 220)
            );
        } else if !detail.is_empty() {
            e.message = format!("{} Details: {}", e.message, truncate(&detail, 220));
        }
    }
    e
}

impl GeminiClient {
    pub async fn generate_image(
        &self,
        api_key: &str,
        model: &str,
        req: &ImageGenerateRequest,
    ) -> Result<ImageGenerateResult, AppError> {
        let timeout =
            Duration::from_millis(req.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS).min(600_000));
        let url = format!("{}/v1beta/models/{}:generateContent", self.base_url, model);
        let response = self
            .http
            .post(&url)
            .header("x-goog-api-key", api_key)
            .timeout(timeout)
            .json(&build_body(req))
            .send()
            .await
            .map_err(|e| {
                if e.is_timeout() {
                    AppError::new(
                        ErrorCode::Timeout,
                        "Gemini took too long to respond. Please retry.",
                    )
                } else {
                    AppError::new(
                        ErrorCode::UpstreamUnavailable,
                        format!(
                            "Could not reach Gemini: {}",
                            truncate(&e.without_url().to_string(), 300)
                        ),
                    )
                }
            })?;
        let status = response.status().as_u16();
        let text = response.text().await.unwrap_or_default();
        if !(200..300).contains(&status) {
            return Err(map_image_error(status, &text));
        }
        let body: Value = serde_json::from_str(&text).map_err(|_| {
            AppError::new(
                ErrorCode::UpstreamError,
                "Gemini returned an unreadable response.",
            )
        })?;
        let (data_base64, mime) = parse_response(&body)?;
        Ok(ImageGenerateResult {
            data_base64,
            mime,
            model: model.to_string(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::ai::hf_image::ImageBackend;

    fn req() -> ImageGenerateRequest {
        ImageGenerateRequest {
            request_id: "r".into(),
            backend: ImageBackend::Gemini,
            references: vec!["AQID".into()],
            prompt: "a room".into(),
            width: 1024,
            height: 768,
            timeout_ms: None,
        }
    }

    #[test]
    fn picks_nearest_aspect_ratio() {
        assert_eq!(aspect_ratio(1024, 768), "4:3");
        assert_eq!(aspect_ratio(1000, 1000), "1:1");
        assert_eq!(aspect_ratio(1920, 1080), "16:9");
        assert_eq!(aspect_ratio(600, 900), "2:3");
    }

    #[test]
    fn body_has_prompt_then_references() {
        let b = build_body(&req());
        assert_eq!(b["contents"][0]["parts"][0]["text"], "a room");
        assert_eq!(b["contents"][0]["parts"][1]["inlineData"]["data"], "AQID");
        assert_eq!(b["generationConfig"]["imageConfig"]["aspectRatio"], "4:3");
    }

    #[test]
    fn explains_zero_image_quota() {
        let body = r#"{"error":{"code":429,"message":"You exceeded your current quota. limit: 0, model: gemini-2.5-flash-image"}}"#;
        let e = map_image_error(429, body);
        assert!(e.message.contains("no image-generation quota"));
        assert_eq!(e.code, ErrorCode::RateLimited);
        assert!(map_image_error(429, "{}").message.contains("rate limit"));
    }

    #[test]
    fn parses_image_part_and_errors() {
        let ok = json!({"candidates":[{"content":{"parts":[{"text":"hi"},{"inlineData":{"mimeType":"image/png","data":"AQID"}}]}}]});
        assert_eq!(
            parse_response(&ok).unwrap(),
            ("AQID".to_string(), "image/png".to_string())
        );
        let blocked = json!({"promptFeedback":{"blockReason":"SAFETY"}});
        assert_eq!(
            parse_response(&blocked).unwrap_err().code,
            ErrorCode::ContentBlocked
        );
        let text_only =
            json!({"candidates":[{"content":{"parts":[{"text":"sorry"}]},"finishReason":"STOP"}]});
        assert_eq!(
            parse_response(&text_only).unwrap_err().code,
            ErrorCode::EmptyResponse
        );
        let safety = json!({"candidates":[{"finishReason":"IMAGE_SAFETY"}]});
        assert_eq!(
            parse_response(&safety).unwrap_err().code,
            ErrorCode::ContentBlocked
        );
    }
}
