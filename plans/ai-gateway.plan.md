# Feature: AI Gateway

## Goal & Current Behavior
- A single provider-agnostic text/JSON generation API over Gemini and Ollama, with streaming, cancellation, status, and an audit log.
- Legacy: `src/services/geminiService.ts` (WebView `@google/genai`, validation, error codes), `src/services/localAiService.ts`
  (Ollama via the tauri http plugin, timeouts, retry hooks), `src/services/aiProvider.ts` (preference router, `generateAiText`,
  `generateAiJson`, `checkAiStatus`), `src/services/aiLog.ts` (JSONL in `AppLocalData/ai-logs/ai-log.jsonl`, browser fallback
  capped at 5000 lines), and `docs/gemini-integration.md`.

## Data & API Contracts
- `AiGenerateRequest`:
  `{ requestId, operation, prompt, systemInstruction?, model?, temperature?, maxOutputTokens?, responseJsonSchema?, numContext?, numPredict?, timeoutMs? }`
- `ai_generate(req, onChunk: Channel<string>) -> { text, provider, model, finishReason?, usage?: { promptTokens, candidateTokens, totalTokens } }`
- `ai_cancel(requestId)`. A cancelled request rejects with CANCELLED.
- `ai_status() -> { provider, online, models[], baseUrl?, error?, missingKeys? }`. Resolves `auto` the same way as generation.
- `ai_log_list({ limit<=500, before? }) -> AiLogEntry[]`; `ai_log_export(path)` writes JSONL;
  `AiLogEntry = { ts, operation, provider, model, outcome, output?, error? }`.
- Rust `services/ai/{router,gemini,ollama}.rs`. Gemini uses `POST …/models/{model}:streamGenerateContent?alt=sse`.
- TS `services/ai/aiClient.ts`: `generateText(prompt, opts)` and `generateJson<T>(prompt, schema: ZodType<T>, jsonSchema, opts)`.
  `opts = { signal, onChunk, onTimeout, onRetryLimit, operation, model, temperature }`.

## Edge Cases & Rules
- Request validation (Rust, VALIDATION unless noted):
  - Unknown fields are rejected. prompt is trimmed, non-empty, ≤ 20,000 chars. systemInstruction ≤ 8,000 chars (blank → none).
  - model matches `^[a-z0-9][a-z0-9._-]{1,80}$`. Gemini models must be in the allowlist `[geminiModel, geminiFastModel]`, else INVALID_MODEL.
  - temperature in [0, 2]. maxOutputTokens ≤ 32,768.
- Provider resolution: `auto` → gemini if `secrets_status.geminiConfigured`, else ollama. An explicit preference is honored even when
  that provider is unavailable, so the UI can show the error.
- Gemini errors map to: NOT_CONFIGURED, RATE_LIMITED (+retryAfterSeconds), CONTENT_BLOCKED, MODEL_NOT_FOUND, UPSTREAM_AUTH,
  UPSTREAM_UNAVAILABLE, TIMEOUT (70 s default), EMPTY_RESPONSE, UPSTREAM_ERROR.
- Ollama: base `http://127.0.0.1:11434` (`/api/tags`, `/api/generate`, `stream:true`, `format: <schema>` for JSON).
  Model preference order is `llama3.2`, `qwen2.5`, `mistral`, matched exactly or by `<name>:` prefix, else the first installed model.
  Ollama has no system field: send `systemInstruction + "\n\n" + prompt`.
- Timeout UX (TS): when `timeoutMs` elapses, call `onTimeout(respond)`. If no answer comes within 10 s, abort via `ai_cancel`.
- Every output or error is appended to `ai_log` with the operation label (the label is never sent to the model). Logging failures are swallowed.
  Retention keeps the newest 5000 rows.
- The key never leaves Rust. Once this lands, remove the `http:*` capability and the googleapis/localhost CSP entries.

## Rebuild Checklist
- [ ] Step 1: DTOs + zod schemas; `ai_log` repo with retention; provider trait with HTTP mocked in tests.
- [ ] Step 2: gemini + ollama clients (SSE/NDJSON streaming, cancel via `CancellationToken` map), router, commands.
- [ ] Step 3: TS `aiClient` (`generateJson` = parse + zod + domain validator), provider picker, AI log viewer/export, status chip.
- [ ] Step 4: port `geminiService.test.ts`, `localAiService.test.ts`, `aiProvider.test.ts`, `aiLog.test.ts`; error-mapping table test; cancel test.
