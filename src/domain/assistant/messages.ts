export type ChatRole = "user" | "assistant" | "system";
export type ChatStatus = "streaming" | "done" | "error" | "cancelled";

/** In-memory only: chat history is never persisted. */
export type ChatMessage = {
  id: string;
  role: ChatRole;
  text: string;
  status: ChatStatus;
  provider?: string;
  model?: string;
  /** What produced the text; the compliance panel stays the source of truth, AI audits are advisory. */
  kind?: "question" | "audit" | "offline-audit" | "error";
  /** Set for provider errors so the UI can offer a follow-up (open settings, wait and retry). */
  hint?: ErrorHint;
};

export type ErrorHint = { action?: "open-settings"; retryAfterSeconds?: number };
