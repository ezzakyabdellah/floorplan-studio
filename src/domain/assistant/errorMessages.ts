import type { AppError, ErrorCode } from "../shared/errors";
import type { ErrorHint } from "./messages";

export type DescribedError = { text: string; hint: ErrorHint };

const GUIDANCE: Partial<Record<ErrorCode, { suffix?: string; hint?: ErrorHint }>> = {
  NOT_CONFIGURED: { suffix: " Add your key in Settings.", hint: { action: "open-settings" } },
  UPSTREAM_AUTH: { suffix: " Check the key in Settings.", hint: { action: "open-settings" } },
  UPSTREAM_UNAVAILABLE: { suffix: " If you use Ollama, make sure it is running." },
  MODEL_NOT_FOUND: { suffix: " Choose another model, or pull it with Ollama." },
  INVALID_MODEL: { suffix: " Pick a model from the provider list." },
  CONTENT_BLOCKED: { suffix: " Try rephrasing your request." },
  EMPTY_RESPONSE: { suffix: " Please try again." },
  TIMEOUT: { suffix: " You can try again, or switch provider." },
};

/**
 * Turns a provider/gateway error into user-facing text plus an optional follow-up action.
 * Shared by every AI panel. A rate limit carries `retryAfterSeconds` so the UI can count down.
 */
export function describeAiError(error: Pick<AppError, "code" | "message" | "retryAfterSeconds">): DescribedError {
  const guidance = GUIDANCE[error.code];
  const base = error.message.trim() || "The AI request failed.";
  const alreadyGuided = guidance?.suffix ? base.toLowerCase().includes(guidance.suffix.trim().toLowerCase().replace(/\.$/, "")) : false;
  const text = guidance?.suffix && !alreadyGuided ? `${base}${guidance.suffix}` : base;
  const hint: ErrorHint = { ...guidance?.hint };
  if (error.code === "RATE_LIMITED" && error.retryAfterSeconds && error.retryAfterSeconds > 0) {
    hint.retryAfterSeconds = error.retryAfterSeconds;
  }
  return { text, hint };
}

/** A user-initiated cancel is not an error to display. */
export const isCancelled = (error: Pick<AppError, "code">) => error.code === "CANCELLED";
