use super::lines::LineBuffer;
use super::{truncate, AiResult, Provider, Usage, ValidRequest};
use crate::error::{AppError, ErrorCode};
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::time::Duration;

pub const DEFAULT_BASE_URL: &str = "https://generativelanguage.googleapis.com";
pub const DEFAULT_TIMEOUT_MS: u64 = 70_000;

pub struct GeminiClient {
    pub base_url: String,
    pub http: reqwest::Client,
    pub retry_delay: Duration,
}

impl GeminiClient {
    pub fn new(base_url: &str) -> Self {
        Self {
            base_url: base_url.trim_end_matches('/').to_string(),
            http: reqwest::Client::new(),
            retry_delay: Duration::from_millis(500),
        }
    }
}

/// Parses "retry in 12.3s" or `"retryDelay": "12s"` into whole seconds clamped to 1..=300.
pub fn parse_retry_after(message: &str) -> Option<u32> {
    fn number_after(haystack: &str, marker: &str) -> Option<f64> {
        let lower = haystack.to_ascii_lowercase();
        let start = lower.find(marker)? + marker.len();
        let digits: String = lower[start..]
            .chars()
            .skip_while(|c| !c.is_ascii_digit())
            .take_while(|c| c.is_ascii_digit() || *c == '.')
            .collect();
        digits.parse().ok()
    }
    let secs =
        number_after(message, "retry in ").or_else(|| number_after(message, "\"retrydelay\""))?;
    (secs.is_finite() && secs > 0.0).then(|| secs.ceil().clamp(1.0, 300.0) as u32)
}

fn error_message(body: &str) -> String {
    serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| {
            v.pointer("/error/message")
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .unwrap_or_else(|| body.to_string())
}

fn err(code: ErrorCode, message: impl Into<String>) -> AppError {
    AppError::new(code, message)
}

/// Maps a Gemini HTTP failure to an AppError. 400 keeps `details.upstreamStatus` so the router can fall back.
pub fn map_http_error(status: u16, body: &str) -> AppError {
    let message = error_message(body);
    match status {
        400 => {
            let mut e = err(
                ErrorCode::Validation,
                format!("Gemini rejected the request: {}", truncate(&message, 400)),
            );
            e.details = Some(json!({ "upstreamStatus": 400 }));
            e
        }
        401 | 403 => err(
            ErrorCode::UpstreamAuth,
            "Gemini rejected the configured API key. Check the Gemini API key in Settings.",
        ),
        404 => err(
            ErrorCode::ModelNotFound,
            format!(
                "The requested Gemini model is unavailable: {}",
                truncate(&message, 400)
            ),
        ),
        429 => {
            let retry = parse_retry_after(&message).or_else(|| parse_retry_after(body));
            let text = match retry {
                Some(s) => format!(
                    "Gemini rate limit reached. Retry in about {s} second{}.",
                    if s == 1 { "" } else { "s" }
                ),
                None => "Gemini rate limit reached. Wait a moment before trying again.".to_string(),
            };
            let mut e = err(ErrorCode::RateLimited, text);
            e.retry_after_seconds = retry;
            e
        }
        408 | 504 => err(
            ErrorCode::Timeout,
            "Gemini took too long to respond. Please retry.",
        ),
        s if s >= 500 => err(
            ErrorCode::UpstreamUnavailable,
            "Gemini is temporarily unavailable. Please retry shortly.",
        ),
        _ => err(
            ErrorCode::UpstreamError,
            format!("Gemini request failed: {}", truncate(&message, 400)),
        ),
    }
}

fn map_transport_error(e: reqwest::Error) -> AppError {
    if e.is_timeout() {
        err(
            ErrorCode::Timeout,
            "Gemini took too long to respond. Please retry.",
        )
    } else {
        err(
            ErrorCode::UpstreamUnavailable,
            format!(
                "Could not reach Gemini: {}",
                truncate(&e.without_url().to_string(), 300)
            ),
        )
    }
}

pub fn build_body(req: &ValidRequest) -> Value {
    let mut generation = serde_json::Map::new();
    if let Some(t) = req.temperature {
        generation.insert("temperature".into(), json!(t));
    }
    if let Some(n) = req.max_output_tokens {
        generation.insert("maxOutputTokens".into(), json!(n));
    }
    if let Some(schema) = &req.response_json_schema {
        generation.insert("responseMimeType".into(), json!("application/json"));
        // An empty schema object means "any JSON" (plain JSON mode).
        if !schema.as_object().is_some_and(|o| o.is_empty()) {
            generation.insert("responseJsonSchema".into(), schema.clone());
        }
    }
    let mut body = json!({ "contents": [{ "role": "user", "parts": [{ "text": req.prompt }] }] });
    if let Some(s) = &req.system_instruction {
        body["systemInstruction"] = json!({ "parts": [{ "text": s }] });
    }
    if !generation.is_empty() {
        body["generationConfig"] = Value::Object(generation);
    }
    body
}

const BLOCKING_FINISH: [&str; 5] = [
    "SAFETY",
    "RECITATION",
    "BLOCKLIST",
    "PROHIBITED_CONTENT",
    "SPII",
];

#[derive(Default)]
struct Accumulator {
    text: String,
    finish_reason: Option<String>,
    model_version: Option<String>,
    usage: Option<Usage>,
    prompt_block: Option<String>,
}

impl Accumulator {
    /// Applies one SSE event; returns the new text delta, if any.
    fn apply(&mut self, event: &Value) -> Result<Option<String>, AppError> {
        if let Some(e) = event.get("error") {
            let status = e.get("code").and_then(Value::as_u64).unwrap_or(500) as u16;
            return Err(map_http_error(status, &event.to_string()));
        }
        if let Some(b) = event
            .pointer("/promptFeedback/blockReason")
            .and_then(Value::as_str)
        {
            self.prompt_block = Some(b.to_string());
        }
        if let Some(m) = event.get("modelVersion").and_then(Value::as_str) {
            self.model_version = Some(m.to_string());
        }
        if let Some(u) = event.get("usageMetadata") {
            let n = |k: &str| u.get(k).and_then(Value::as_u64).map(|v| v as u32);
            self.usage = Some(Usage {
                prompt_tokens: n("promptTokenCount"),
                candidate_tokens: n("candidatesTokenCount"),
                total_tokens: n("totalTokenCount"),
            });
        }
        let candidate = event.pointer("/candidates/0");
        if let Some(f) = candidate
            .and_then(|c| c.get("finishReason"))
            .and_then(Value::as_str)
        {
            self.finish_reason = Some(f.to_string());
        }
        let delta: String = candidate
            .and_then(|c| c.pointer("/content/parts"))
            .and_then(Value::as_array)
            .map(|parts| {
                parts
                    .iter()
                    .filter_map(|p| p.get("text").and_then(Value::as_str))
                    .collect()
            })
            .unwrap_or_default();
        if delta.is_empty() {
            return Ok(None);
        }
        self.text.push_str(&delta);
        Ok(Some(delta))
    }

    fn finish(self, requested_model: &str) -> Result<AiResult, AppError> {
        let text = self.text.trim().to_string();
        if text.is_empty() {
            let blocked = self.prompt_block.clone().or_else(|| {
                self.finish_reason
                    .clone()
                    .filter(|f| BLOCKING_FINISH.contains(&f.as_str()))
            });
            if let Some(reason) = blocked {
                return Err(err(ErrorCode::ContentBlocked, format!("Gemini blocked the response ({reason}). Rephrase the prompt and try again.")));
            }
            if self.finish_reason.as_deref() == Some("MAX_TOKENS") {
                return Err(err(
                    ErrorCode::EmptyResponse,
                    "Gemini stopped at the output token limit before producing text. Increase maxOutputTokens.",
                ));
            }
            return Err(err(
                ErrorCode::EmptyResponse,
                "Gemini returned an empty response. Please retry.",
            ));
        }
        if self.finish_reason.as_deref() == Some("MAX_TOKENS") {
            return Err(err(
                ErrorCode::UpstreamError,
                "Gemini stopped at the output token limit before finishing the response. The result was truncated; increase maxOutputTokens or shorten the prompt.",
            ));
        }
        Ok(AiResult {
            text,
            provider: Provider::Gemini,
            model: self
                .model_version
                .unwrap_or_else(|| requested_model.to_string()),
            finish_reason: self.finish_reason,
            usage: self.usage,
        })
    }
}

impl GeminiClient {
    /// Models that support `generateContent`, without the `models/` prefix, sorted. The key goes only in a header.
    pub async fn list_models(&self, api_key: &str) -> Result<Vec<String>, AppError> {
        let url = format!("{}/v1beta/models?pageSize=1000", self.base_url);
        let response = self
            .http
            .get(&url)
            .header("x-goog-api-key", api_key)
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .map_err(map_transport_error)?;
        let status = response.status().as_u16();
        let text = response.text().await.unwrap_or_default();
        if !(200..300).contains(&status) {
            return Err(map_http_error(status, &text));
        }
        let value: Value = serde_json::from_str(&text).map_err(|_| {
            err(
                ErrorCode::UpstreamError,
                "Gemini returned an unreadable model list.",
            )
        })?;
        let mut models: Vec<String> = value
            .get("models")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter(|m| {
                m.get("supportedGenerationMethods")
                    .and_then(Value::as_array)
                    .is_some_and(|methods| {
                        methods
                            .iter()
                            .any(|x| x.as_str() == Some("generateContent"))
                    })
            })
            .filter_map(|m| m.get("name").and_then(Value::as_str))
            .map(|n| n.strip_prefix("models/").unwrap_or(n).to_string())
            .filter(|n| n.starts_with("gemini"))
            .collect();
        models.sort();
        models.dedup();
        Ok(models)
    }

    /// Streams a generation. `on_chunk` receives text deltas as they arrive. The API key goes only in a header.
    pub async fn generate(
        &self,
        api_key: &str,
        model: &str,
        req: &ValidRequest,
        on_chunk: &(dyn Fn(&str) + Send + Sync),
    ) -> Result<AiResult, AppError> {
        let url = format!(
            "{}/v1beta/models/{}:streamGenerateContent?alt=sse",
            self.base_url, model
        );
        let body = build_body(req);

        let mut attempt = 0;
        let response = loop {
            let response = self
                .http
                .post(&url)
                .header("x-goog-api-key", api_key)
                .json(&body)
                .send()
                .await
                .map_err(map_transport_error)?;
            let status = response.status().as_u16();
            if response.status().is_success() {
                break response;
            }
            let text = response.text().await.unwrap_or_default();
            // Only transient server errors are retried; 429 surfaces immediately so the UI can show Retry-After.
            if matches!(status, 500 | 502 | 503 | 504) && attempt == 0 {
                attempt += 1;
                tokio::time::sleep(self.retry_delay).await;
                continue;
            }
            return Err(map_http_error(status, &text));
        };

        let mut acc = Accumulator::default();
        let mut lines = LineBuffer::default();
        let mut stream = response.bytes_stream();
        let handle = |line: &str, acc: &mut Accumulator| -> Result<(), AppError> {
            let Some(data) = line.strip_prefix("data:") else {
                return Ok(());
            };
            let Ok(event) = serde_json::from_str::<Value>(data.trim()) else {
                return Ok(());
            };
            if let Some(delta) = acc.apply(&event)? {
                on_chunk(&delta);
            }
            Ok(())
        };
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(map_transport_error)?;
            for line in lines.push(&chunk) {
                handle(&line, &mut acc)?;
            }
        }
        if let Some(rest) = lines.finish() {
            handle(&rest, &mut acc)?;
        }
        acc.finish(model)
    }
}

#[cfg(test)]
mod tests {
    use super::super::testutil::{serve, Script};
    use super::*;

    fn request() -> ValidRequest {
        ValidRequest {
            operation: "op".into(),
            prompt: "hi".into(),
            system_instruction: Some("be brief".into()),
            model: None,
            temperature: Some(0.2),
            max_output_tokens: Some(100),
            response_json_schema: None,
            num_context: None,
            num_predict: None,
            timeout_ms: None,
        }
    }

    fn event(text: &str, finish: Option<&str>) -> String {
        let mut c = json!({ "content": { "parts": [{ "text": text }] } });
        if let Some(f) = finish {
            c["finishReason"] = json!(f);
        }
        format!(
            "data: {}\n\n",
            json!({ "candidates": [c], "modelVersion": "m-1", "usageMetadata": { "promptTokenCount": 3, "candidatesTokenCount": 4, "totalTokenCount": 7 } })
        )
    }

    #[test]
    fn error_mapping_table() {
        let cases: &[(u16, &str, ErrorCode)] = &[
            (400, "bad", ErrorCode::Validation),
            (401, "", ErrorCode::UpstreamAuth),
            (403, "", ErrorCode::UpstreamAuth),
            (404, "no model", ErrorCode::ModelNotFound),
            (429, "", ErrorCode::RateLimited),
            (408, "", ErrorCode::Timeout),
            (504, "", ErrorCode::Timeout),
            (500, "", ErrorCode::UpstreamUnavailable),
            (503, "", ErrorCode::UpstreamUnavailable),
            (418, "teapot", ErrorCode::UpstreamError),
        ];
        for (status, body, code) in cases {
            assert_eq!(map_http_error(*status, body).code, *code, "status {status}");
        }
        assert_eq!(
            map_http_error(400, "x").details.unwrap()["upstreamStatus"],
            400
        );
        assert!(map_http_error(401, "").message.contains("Settings"));
    }

    #[test]
    fn rate_limit_parses_retry_hints() {
        let e = map_http_error(
            429,
            r#"{"error":{"message":"Quota exceeded. Please retry in 12.3s."}}"#,
        );
        assert_eq!(e.retry_after_seconds, Some(13));
        assert_eq!(
            e.message,
            "Gemini rate limit reached. Retry in about 13 seconds."
        );
        let e = map_http_error(
            429,
            r#"{"error":{"message":"x","details":[{"retryDelay":"1s"}]}}"#,
        );
        assert_eq!(e.retry_after_seconds, Some(1));
        assert_eq!(
            e.message,
            "Gemini rate limit reached. Retry in about 1 second."
        );
        let e = map_http_error(429, "plain");
        assert_eq!(e.retry_after_seconds, None);
        assert_eq!(
            e.message,
            "Gemini rate limit reached. Wait a moment before trying again."
        );
        assert_eq!(parse_retry_after("retry in 9999s"), Some(300));
    }

    #[test]
    fn body_includes_system_instruction_and_json_schema() {
        let mut r = request();
        r.response_json_schema = Some(json!({ "type": "object" }));
        let b = build_body(&r);
        assert_eq!(b["systemInstruction"]["parts"][0]["text"], "be brief");
        assert_eq!(
            b["generationConfig"]["responseMimeType"],
            "application/json"
        );
        assert_eq!(b["generationConfig"]["maxOutputTokens"], 100);
        assert!(build_body(&ValidRequest {
            system_instruction: None,
            temperature: None,
            max_output_tokens: None,
            ..request()
        })
        .get("generationConfig")
        .is_none());
    }

    #[test]
    fn finish_rules() {
        let blocked = Accumulator {
            prompt_block: Some("SAFETY".into()),
            ..Default::default()
        }
        .finish("m")
        .unwrap_err();
        assert_eq!(blocked.code, ErrorCode::ContentBlocked);
        let blocked = Accumulator {
            finish_reason: Some("RECITATION".into()),
            ..Default::default()
        }
        .finish("m")
        .unwrap_err();
        assert_eq!(blocked.code, ErrorCode::ContentBlocked);
        let maxed = Accumulator {
            finish_reason: Some("MAX_TOKENS".into()),
            ..Default::default()
        }
        .finish("m")
        .unwrap_err();
        assert_eq!(maxed.code, ErrorCode::EmptyResponse);
        assert!(maxed.message.contains("Increase maxOutputTokens"));
        let empty = Accumulator::default().finish("m").unwrap_err();
        assert_eq!(
            empty.message,
            "Gemini returned an empty response. Please retry."
        );
        let truncated = Accumulator {
            text: "partial".into(),
            finish_reason: Some("MAX_TOKENS".into()),
            ..Default::default()
        }
        .finish("m")
        .unwrap_err();
        assert_eq!(truncated.code, ErrorCode::UpstreamError);
        let ok = Accumulator {
            text: " fine ".into(),
            ..Default::default()
        }
        .finish("req")
        .unwrap();
        assert_eq!((ok.text.as_str(), ok.model.as_str()), ("fine", "req"));
    }

    #[tokio::test]
    async fn streams_chunks_and_sends_key_only_in_header() {
        let server = serve(vec![Script::new(
            200,
            "text/event-stream",
            &[&event("Hel", None), &event("lo", Some("STOP"))],
        )])
        .await;
        let client = GeminiClient::new(&server.base_url);
        let chunks = std::sync::Mutex::new(Vec::<String>::new());
        let result = client
            .generate("SECRET-KEY", "gemini-x", &request(), &|c| {
                chunks.lock().unwrap().push(c.to_string())
            })
            .await
            .unwrap();
        assert_eq!(result.text, "Hello");
        assert_eq!(*chunks.lock().unwrap(), vec!["Hel", "lo"]);
        assert_eq!(result.model, "m-1");
        assert_eq!(result.usage.unwrap().total_tokens, Some(7));
        let raw = server.requests.lock().unwrap()[0].clone();
        let head = raw.split("\r\n\r\n").next().unwrap().to_ascii_lowercase();
        assert!(head.contains("x-goog-api-key: secret-key"));
        assert!(head.starts_with("post /v1beta/models/gemini-x:streamgeneratecontent?alt=sse"));
        assert!(!head.lines().next().unwrap().contains("secret"));
    }

    #[tokio::test]
    async fn lists_text_models_with_the_key_only_in_a_header() {
        let body = r#"{"models":[
            {"name":"models/gemini-b","supportedGenerationMethods":["generateContent"]},
            {"name":"models/gemini-a","supportedGenerationMethods":["generateContent","countTokens"]},
            {"name":"models/embedding-001","supportedGenerationMethods":["embedContent"]},
            {"name":"models/gemini-embed","supportedGenerationMethods":["embedContent"]},
            {"name":"models/imagen-x","supportedGenerationMethods":["generateContent"]}]}"#;
        let server = serve(vec![Script::new(200, "application/json", &[body])]).await;
        let models = GeminiClient::new(&server.base_url)
            .list_models("SECRET-KEY")
            .await
            .unwrap();
        assert_eq!(models, vec!["gemini-a", "gemini-b"]);
        let raw = server.requests.lock().unwrap()[0].clone();
        let head = raw.split("\r\n\r\n").next().unwrap().to_ascii_lowercase();
        assert!(head.contains("x-goog-api-key: secret-key"));
        assert!(!head.lines().next().unwrap().contains("secret"));

        let denied = serve(vec![Script::new(403, "application/json", &["{}"])]).await;
        assert!(GeminiClient::new(&denied.base_url)
            .list_models("k")
            .await
            .is_err());
    }

    #[tokio::test]
    async fn retries_transient_errors_once_but_not_429() {
        let ok = Script::new(200, "text/event-stream", &[&event("ok", Some("STOP"))]);
        let server = serve(vec![Script::new(503, "application/json", &["{}"]), ok]).await;
        let mut client = GeminiClient::new(&server.base_url);
        client.retry_delay = Duration::ZERO;
        assert_eq!(
            client
                .generate("k", "m", &request(), &|_| {})
                .await
                .unwrap()
                .text,
            "ok"
        );
        assert_eq!(server.requests.lock().unwrap().len(), 2);

        let server = serve(vec![Script::new(
            429,
            "application/json",
            &[r#"{"error":{"message":"retry in 2s"}}"#],
        )])
        .await;
        let mut client = GeminiClient::new(&server.base_url);
        client.retry_delay = Duration::ZERO;
        let e = client
            .generate("k", "m", &request(), &|_| {})
            .await
            .unwrap_err();
        assert_eq!(
            (e.code, e.retry_after_seconds),
            (ErrorCode::RateLimited, Some(2))
        );
        assert_eq!(server.requests.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn unreachable_host_is_upstream_unavailable_without_leaking_key() {
        let client = GeminiClient::new("http://127.0.0.1:1");
        let e = client
            .generate("SECRET-KEY", "m", &request(), &|_| {})
            .await
            .unwrap_err();
        assert_eq!(e.code, ErrorCode::UpstreamUnavailable);
        assert!(!e.message.contains("SECRET"));
    }
}
