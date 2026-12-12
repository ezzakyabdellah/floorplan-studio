import { AppError } from "../../domain/shared/errors";
import type { AiGenerateRequest } from "../../domain/ai/ai.schema";

type Args = Record<string, unknown> | undefined;
type Emit = (chunk: string) => void;
type Result = { text: string; provider: "gemini" | "ollama"; model: string };
export type FakeAiBehavior = (req: AiGenerateRequest, emit: Emit, signal: AbortSignal) => Promise<Result> | Result;

const defaultBehavior: FakeAiBehavior = (_req, emit) => {
  emit("(fake AI response)");
  return { text: "(fake AI response)", provider: "ollama", model: "fake" };
};

let behavior: FakeAiBehavior = defaultBehavior;
const OFFLINE_STATUS = { provider: "ollama", online: false, models: ["llama3.2"], baseUrl: "http://127.0.0.1:11434", error: "Not available in browser preview" };
let status: Record<string, unknown> = OFFLINE_STATUS;

/** Lets tests choose what `ai_status` reports (null restores the offline default). */
export function setFakeAiStatus(next: Record<string, unknown> | null): void {
  status = next ?? OFFLINE_STATUS;
}
const inflight = new Map<string, AbortController>();
let logEntries: unknown[] = [];

export function setFakeAiBehavior(next: FakeAiBehavior | null): void {
  behavior = next ?? defaultBehavior;
}

let hfToken = false;
// 1x1 transparent PNG.
const FAKE_PNG_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const hfStatusValue = () => ({ configured: hfToken, source: hfToken ? "keyring" : "none", model: "Tongyi-MAI/Z-Image-Turbo" });

export function resetFakeAi(): void {
  hfToken = false;
  behavior = defaultBehavior;
  status = OFFLINE_STATUS;
  inflight.clear();
  logEntries = [];
}

export const aiHandlers: Record<string, (args: Args) => unknown> = {
  ai_generate: async (args) => {
    const req = args?.req as AiGenerateRequest;
    const channel = args?.onChunk as { onmessage?: Emit } | undefined;
    const emit: Emit = (c) => channel?.onmessage?.(c);
    const controller = new AbortController();
    inflight.set(req.requestId, controller);
    try {
      const cancelled = new Promise<never>((_, reject) =>
        controller.signal.addEventListener("abort", () => reject(new AppError("CANCELLED", "The AI request was cancelled."))),
      );
      cancelled.catch(() => undefined); // never an unhandled rejection if the behavior throws first
      const result = await Promise.race([Promise.resolve(behavior(req, emit, controller.signal)), cancelled]);
      logEntries.unshift({
        id: logEntries.length + 1,
        ts: "2024-01-01T00:00:00Z",
        operation: req.operation,
        provider: result.provider,
        model: result.model,
        outcome: "output",
        output: result.text,
      });
      return result;
    } finally {
      inflight.delete(req.requestId);
    }
  },
  hf_status: () => hfStatusValue(),
  hf_set_token: (args) => {
    if (!String(args?.token ?? "").trim().startsWith("hf_")) throw new AppError("VALIDATION", "Enter a valid Hugging Face access token (it starts with hf_).");
    hfToken = true;
    return hfStatusValue();
  },
  hf_clear_token: () => {
    hfToken = false;
    return hfStatusValue();
  },
  ai_generate_image: (args) => {
    const backend = (args?.req as { backend?: string } | undefined)?.backend;
    if (backend !== "gemini" && !hfToken) throw new AppError("NOT_CONFIGURED", "Add a Hugging Face access token in Settings to generate images.");
    return { dataBase64: FAKE_PNG_BASE64, mime: "image/png", model: "Tongyi-MAI/Z-Image-Turbo" };
  },
  ai_cancel: (args) => {
    const c = inflight.get(String(args?.requestId));
    c?.abort();
    return Boolean(c);
  },
  ai_status: () => status,
  ai_list_models: () => ({
    gemini: [],
    geminiError: "Add a Gemini API key to list Gemini models.",
    ollama: ((status.models as string[] | undefined) ?? []).slice(),
    ollamaError: null,
  }),
  ai_log_list: () => logEntries,
  ai_log_export: () => null,
  ai_log_record_error: (args) => {
    logEntries.unshift({ id: logEntries.length + 1, ts: "2024-01-01T00:00:00Z", operation: args?.operation, provider: args?.provider ?? "unknown", model: args?.model ?? "unknown", outcome: "error", error: args?.message });
    return null;
  },
  ai_log_import_legacy: () => 0,
};
