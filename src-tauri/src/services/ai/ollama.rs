use super::lines::LineBuffer;
use super::{truncate, AiResult, Provider, ValidRequest};
use crate::error::{AppError, ErrorCode};
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::time::Duration;

pub const DEFAULT_BASE_URL: &str = "http://127.0.0.1:11434";
pub const DEFAULT_TIMEOUT_MS: u64 = 90_000;
pub const PREFERRED_MODELS: [&str; 3] = ["llama3.2", "qwen2.5", "mistral"];
const STATUS_TIMEOUT: Duration = Duration::from_millis(2200);

pub struct OllamaClient {
    pub base_url: String,
    pub http: reqwest::Client,
}

impl OllamaClient {
    pub fn new(base_url: &str) -> Self {
        Self {
            base_url: base_url.trim_end_matches('/').to_string(),
            http: reqwest::Client::new(),
        }
    }

    fn unreachable(&self) -> AppError {
        AppError::new(
            ErrorCode::UpstreamUnavailable,
            format!(
                "Could not reach Ollama at {}. Is it running?",
                self.base_url
            ),
        )
    }

    /// Installed model names from `/api/tags`.
    pub async fn list_models(&self, timeout: Duration) -> Result<Vec<String>, AppError> {
        let response = self
            .http
            .get(format!("{}/api/tags", self.base_url))
            .timeout(timeout)
            .send()
            .await
            .map_err(|_| self.unreachable())?;
        if !response.status().is_success() {
            return Err(AppError::new(
                ErrorCode::UpstreamError,
                format!("Ollama responded with {}", response.status().as_u16()),
            ));
        }
        let data: Value = response.json().await.map_err(|_| {
            AppError::new(
                ErrorCode::UpstreamError,
                "Ollama returned an unreadable model list.",
            )
        })?;
        Ok(data
            .get("models")
            .and_then(Value::as_array)
            .map(|models| {
                models
                    .iter()
                    .filter_map(|m| {
                        m.get("name")
                            .or_else(|| m.get("model"))
                            .and_then(Value::as_str)
                            .map(str::to_string)
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    pub async fn status_models(&self) -> Result<Vec<String>, AppError> {
        self.list_models(STATUS_TIMEOUT).await
    }

    pub async fn generate(
        &self,
        model: &str,
        req: &ValidRequest,
        on_chunk: &(dyn Fn(&str) + Send + Sync),
    ) -> Result<AiResult, AppError> {
        let body = build_body(model, req);
        let response = self
            .http
            .post(format!("{}/api/generate", self.base_url))
            .json(&body)
            .send()
            .await
            .map_err(|_| self.unreachable())?;
        let status = response.status().as_u16();
        if !response.status().is_success() {
            let detail = response.text().await.unwrap_or_default();
            let detail = error_text(&detail);
            return Err(if status == 404 {
                AppError::new(
                    ErrorCode::ModelNotFound,
                    format!(
                        "Ollama model \"{model}\" is not installed. Run `ollama pull {model}`."
                    ),
                )
            } else {
                AppError::new(
                    ErrorCode::UpstreamError,
                    format!(
                        "Ollama request failed ({status}){}",
                        if detail.is_empty() {
                            String::new()
                        } else {
                            format!(": {}", truncate(&detail, 180))
                        }
                    ),
                )
            });
        }

        let mut text = String::new();
        let mut done_reason: Option<String> = None;
        let mut usage = super::Usage::default();
        let mut lines = LineBuffer::default();
        let mut stream = response.bytes_stream();
        let mut handle = |line: &str| -> Result<(), AppError> {
            let line = line.trim();
            if line.is_empty() {
                return Ok(());
            }
            let Ok(payload) = serde_json::from_str::<Value>(line) else {
                return Ok(());
            };
            if let Some(e) = payload.get("error").and_then(Value::as_str) {
                return Err(AppError::new(ErrorCode::UpstreamError, e.to_string()));
            }
            if let Some(r) = payload.get("done_reason").and_then(Value::as_str) {
                done_reason = Some(r.to_string());
            }
            if let Some(n) = payload.get("prompt_eval_count").and_then(Value::as_u64) {
                usage.prompt_tokens = Some(n as u32);
            }
            if let Some(n) = payload.get("eval_count").and_then(Value::as_u64) {
                usage.candidate_tokens = Some(n as u32);
            }
            if let Some(chunk) = payload
                .get("response")
                .and_then(Value::as_str)
                .filter(|c| !c.is_empty())
            {
                text.push_str(chunk);
                on_chunk(chunk);
            }
            Ok(())
        };
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|_| self.unreachable())?;
            for line in lines.push(&chunk) {
                handle(&line)?;
            }
        }
        if let Some(rest) = lines.finish() {
            handle(&rest)?;
        }

        let text = text.trim().to_string();
        let json_mode = req.response_json_schema.is_some();
        if text.is_empty() {
            return Err(AppError::new(
                ErrorCode::EmptyResponse,
                if json_mode {
                    "Ollama returned an empty JSON response."
                } else {
                    "Ollama returned an empty response."
                },
            ));
        }
        if done_reason.as_deref() == Some("length") {
            return Err(AppError::new(
                ErrorCode::UpstreamError,
                if json_mode {
                    "Ollama stopped at the output token limit before finishing the JSON response. Increase num_predict."
                } else {
                    "Ollama stopped at the output token limit before finishing the response. Increase num_predict."
                },
            ));
        }
        usage.total_tokens = match (usage.prompt_tokens, usage.candidate_tokens) {
            (Some(a), Some(b)) => Some(a + b),
            _ => None,
        };
        Ok(AiResult {
            text,
            provider: Provider::Ollama,
            model: model.to_string(),
            finish_reason: done_reason,
            usage: (usage.prompt_tokens.is_some() || usage.candidate_tokens.is_some())
                .then_some(usage),
        })
    }
}

fn error_text(body: &str) -> String {
    serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v.get("error").and_then(Value::as_str).map(str::to_string))
        .unwrap_or_else(|| body.trim().to_string())
}

/// Ollama has no system field here, so the instruction is prepended to the prompt.
pub fn combined_prompt(req: &ValidRequest) -> String {
    match &req.system_instruction {
        Some(s) => format!("{s}\n\n{}", req.prompt),
        None => req.prompt.clone(),
    }
}

pub fn build_body(model: &str, req: &ValidRequest) -> Value {
    let json_mode = req.response_json_schema.is_some();
    let mut options = serde_json::Map::new();
    options.insert(
        "temperature".into(),
        json!(req.temperature.unwrap_or(if json_mode { 0.1 } else { 0.2 })),
    );
    let num_predict = req
        .num_predict
        .or(req.max_output_tokens)
        .or(json_mode.then_some(512));
    if let Some(n) = num_predict {
        options.insert("num_predict".into(), json!(n));
    }
    if let Some(n) = req.num_context.or(json_mode.then_some(4096)) {
        options.insert("num_ctx".into(), json!(n));
    }
    let mut body = json!({ "model": model, "prompt": combined_prompt(req), "stream": true, "options": options });
    if let Some(schema) = &req.response_json_schema {
        // An empty schema object means "any JSON".
        body["format"] = if schema.as_object().is_some_and(|o| o.is_empty()) {
            json!("json")
        } else {
            schema.clone()
        };
    }
    body
}

/// Preference order `llama3.2`, `qwen2.5`, `mistral` matched exactly or by `<name>:` prefix, else the first installed model.
pub fn pick_model(installed: &[String]) -> Option<String> {
    for preferred in PREFERRED_MODELS {
        let prefix = format!("{preferred}:");
        if let Some(m) = installed
            .iter()
            .find(|m| m.as_str() == preferred || m.starts_with(&prefix))
        {
            return Some(m.clone());
        }
    }
    installed.first().cloned()
}

pub async fn resolve_model(
    client: &OllamaClient,
    requested: Option<&str>,
) -> Result<String, AppError> {
    if let Some(m) = requested {
        return Ok(m.to_string());
    }
    let installed = client.list_models(Duration::from_secs(5)).await?;
    pick_model(&installed).ok_or_else(|| {
        AppError::new(
            ErrorCode::ModelNotFound,
            "No Ollama models are installed. Run `ollama pull llama3.2` to get started.",
        )
    })
}

#[cfg(test)]
mod tests {
    use super::super::testutil::{serve, Script};
    use super::*;

    fn request() -> ValidRequest {
        ValidRequest {
            operation: "op".into(),
            prompt: "hi".into(),
            system_instruction: Some("sys".into()),
            model: None,
            temperature: None,
            max_output_tokens: None,
            response_json_schema: None,
            num_context: None,
            num_predict: None,
            timeout_ms: None,
        }
    }

    fn names(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn model_preference_order() {
        assert_eq!(
            pick_model(&names(&["mistral:latest", "qwen2.5:7b", "llama3.2:3b"])).as_deref(),
            Some("llama3.2:3b")
        );
        assert_eq!(
            pick_model(&names(&["mistral", "qwen2.5:7b"])).as_deref(),
            Some("qwen2.5:7b")
        );
        assert_eq!(
            pick_model(&names(&["phi3", "gemma"])).as_deref(),
            Some("phi3")
        );
        assert_eq!(
            pick_model(&names(&["llama3.20:x"])).as_deref(),
            Some("llama3.20:x")
        ); // not a prefix match, falls to first
        assert_eq!(pick_model(&[]), None);
    }

    #[test]
    fn body_prepends_system_and_sets_json_options() {
        let b = build_body("m", &request());
        assert_eq!(b["prompt"], "sys\n\nhi");
        assert_eq!(b["stream"], true);
        assert!(b.get("format").is_none());
        assert_eq!(b["options"]["temperature"], 0.2);

        let mut r = request();
        r.response_json_schema = Some(json!({ "type": "object" }));
        let b = build_body("m", &r);
        assert_eq!(b["format"]["type"], "object");
        assert_eq!(b["options"]["num_predict"], 512);
        assert_eq!(b["options"]["num_ctx"], 4096);
        assert_eq!(b["options"]["temperature"], 0.1);
        r.response_json_schema = Some(json!({}));
        assert_eq!(build_body("m", &r)["format"], "json");
    }

    #[tokio::test]
    async fn lists_models_and_resolves_default() {
        let server = serve(vec![Script::new(
            200,
            "application/json",
            &[r#"{"models":[{"name":"mistral:latest"},{"model":"llama3.2:3b"}]}"#],
        )])
        .await;
        let client = OllamaClient::new(&server.base_url);
        assert_eq!(resolve_model(&client, None).await.unwrap(), "llama3.2:3b");
        assert_eq!(
            resolve_model(&client, Some("custom")).await.unwrap(),
            "custom"
        );

        let empty = serve(vec![Script::new(
            200,
            "application/json",
            &[r#"{"models":[]}"#],
        )])
        .await;
        let e = resolve_model(&OllamaClient::new(&empty.base_url), None)
            .await
            .unwrap_err();
        assert_eq!(e.code, ErrorCode::ModelNotFound);
    }

    #[tokio::test]
    async fn streams_ndjson() {
        let lines = ["{\"response\":\"Hel\"}\n", "{\"response\":\"lo\"}\n{\"response\":\"\",\"done\":true,\"done_reason\":\"stop\",\"prompt_eval_count\":2,\"eval_count\":3}\n"];
        let server = serve(vec![Script::new(200, "application/x-ndjson", &lines)]).await;
        let client = OllamaClient::new(&server.base_url);
        let got = std::sync::Mutex::new(String::new());
        let r = client
            .generate("llama3.2", &request(), &|c| got.lock().unwrap().push_str(c))
            .await
            .unwrap();
        assert_eq!(r.text, "Hello");
        assert_eq!(*got.lock().unwrap(), "Hello");
        assert_eq!(r.usage.unwrap().total_tokens, Some(5));
        assert!(server.requests.lock().unwrap()[0].contains("\"prompt\":\"sys\\n\\nhi\""));
    }

    #[tokio::test]
    async fn error_cases() {
        let cases: Vec<(Script, ErrorCode, &str)> = vec![
            (
                Script::new(
                    200,
                    "application/x-ndjson",
                    &["{\"response\":\"\",\"done\":true}\n"],
                ),
                ErrorCode::EmptyResponse,
                "Ollama returned an empty response.",
            ),
            (
                Script::new(
                    200,
                    "application/x-ndjson",
                    &["{\"response\":\"part\"}\n{\"done\":true,\"done_reason\":\"length\"}\n"],
                ),
                ErrorCode::UpstreamError,
                "token limit",
            ),
            (
                Script::new(
                    200,
                    "application/x-ndjson",
                    &["{\"error\":\"model exploded\"}\n"],
                ),
                ErrorCode::UpstreamError,
                "model exploded",
            ),
            (
                Script::new(404, "application/json", &["{\"error\":\"not found\"}"]),
                ErrorCode::ModelNotFound,
                "ollama pull",
            ),
            (
                Script::new(500, "text/plain", &["boom"]),
                ErrorCode::UpstreamError,
                "Ollama request failed (500): boom",
            ),
        ];
        for (script, code, needle) in cases {
            let server = serve(vec![script]).await;
            let e = OllamaClient::new(&server.base_url)
                .generate("m", &request(), &|_| {})
                .await
                .unwrap_err();
            assert_eq!(e.code, code, "{needle}");
            assert!(
                e.message.contains(needle),
                "{} should contain {needle}",
                e.message
            );
        }
        let e = OllamaClient::new("http://127.0.0.1:1")
            .generate("m", &request(), &|_| {})
            .await
            .unwrap_err();
        assert_eq!(e.code, ErrorCode::UpstreamUnavailable);
    }
}
