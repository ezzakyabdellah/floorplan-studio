import type { ZodType } from "zod";
import { AppError } from "../../domain/shared/errors";
import { createId } from "../../domain/shared/ids";
import { err, ok, type Result } from "../../domain/shared/result";
import type { AiResult } from "../../domain/ai/ai.schema";
import * as ipc from "../../infra/ipc/ai";
import { toAppError } from "../../infra/ipc/client";

export const DEFAULT_SOFT_TIMEOUT_MS = 90_000;
export const TIMEOUT_RESPONSE_WINDOW_MS = 10_000;
/** Without an `onTimeout` handler this is a hard limit enforced in Rust. */
const HARD_TIMEOUT_CEILING_MS = 600_000;

export type RetryLimitDetails = { stage: string; attempts: number; batch: number; error: string };

export type GenerateOptions = {
  signal?: AbortSignal;
  onChunk?: (chunk: string) => void;
  /** Called when `timeoutMs` elapses; answer `true` to keep waiting. No answer within 10 s cancels the request. */
  onTimeout?: (respond: (continueWaiting: boolean) => void) => void;
  /** Called when `generateJson` exhausts a retry batch; resolve `true` to try another batch. */
  onRetryLimit?: (details: RetryLimitDetails) => Promise<boolean>;
  /** Log label only. It is never sent to the model. */
  operation?: string;
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  numPredict?: number;
  numContext?: number;
  systemInstruction?: string;
  timeoutMs?: number;
  /** Parse/validate attempts per batch for `generateJson` (default 2). */
  maxAttempts?: number;
  /** `generateJson` only: salvage a value from output that is not valid JSON (for example, truncated rows). */
  recover?: (text: string) => unknown | undefined;
};

type Wire = Parameters<typeof ipc.aiGenerate>[0];

async function send(prompt: string, opts: GenerateOptions, jsonSchema?: Record<string, unknown>): Promise<Result<AiResult>> {
  if (opts.signal?.aborted) return err(new AppError("CANCELLED", "The AI request was cancelled."));

  const requestId = createId();
  const soft = opts.timeoutMs ?? DEFAULT_SOFT_TIMEOUT_MS;
  const req: Wire = {
    requestId,
    operation: opts.operation ?? (jsonSchema ? "ai-json" : "ai-text"),
    prompt,
    systemInstruction: opts.systemInstruction,
    model: opts.model,
    temperature: opts.temperature,
    maxOutputTokens: opts.maxOutputTokens,
    responseJsonSchema: jsonSchema,
    numContext: opts.numContext,
    numPredict: opts.numPredict,
    // With a handler the soft timer below owns the UX; otherwise Rust enforces the limit.
    timeoutMs: opts.onTimeout ? HARD_TIMEOUT_CEILING_MS : soft,
  };

  let timedOut = false;
  let softTimer: ReturnType<typeof setTimeout> | undefined;
  let graceTimer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => void ipc.aiCancel(requestId).catch(() => undefined);

  const onAbort = () => cancel();
  opts.signal?.addEventListener("abort", onAbort);

  if (opts.onTimeout) {
    const onTimeout = opts.onTimeout;
    softTimer = setTimeout(() => {
      let decided = false;
      const respond = (continueWaiting: boolean) => {
        if (decided) return;
        decided = true;
        clearTimeout(graceTimer);
        if (!continueWaiting) {
          timedOut = true;
          cancel();
        }
      };
      graceTimer = setTimeout(() => respond(false), TIMEOUT_RESPONSE_WINDOW_MS);
      try {
        onTimeout(respond);
      } catch {
        respond(false);
      }
    }, soft);
  }

  try {
    return ok(await ipc.aiGenerate(req, opts.onChunk ?? (() => undefined)));
  } catch (e) {
    const error = toAppError(e);
    if (timedOut && error.code === "CANCELLED") {
      return err(new AppError("TIMEOUT", "The AI request took too long and was cancelled."));
    }
    return err(error);
  } finally {
    clearTimeout(softTimer);
    clearTimeout(graceTimer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}

export function generateText(prompt: string, opts: GenerateOptions = {}): Promise<Result<AiResult>> {
  return send(prompt, opts);
}

/**
 * JSON mode (schema-constrained where the provider supports it) that returns the raw text without parsing it.
 * For flows that validate with their own rules and feed the exact output back into a correction prompt.
 */
export function generateJsonText(prompt: string, jsonSchema: Record<string, unknown>, opts: GenerateOptions = {}): Promise<Result<AiResult>> {
  return send(prompt, opts, jsonSchema);
}

/** Pulls the first JSON value out of model output (handles ```json fences and surrounding prose). */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidates = [trimmed, fenced?.[1]?.trim()].filter((c): c is string => Boolean(c));
  const firstBrace = trimmed.search(/[{[]/);
  if (firstBrace > 0) candidates.push(trimmed.slice(firstBrace));
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // try the next candidate
    }
  }
  throw new Error("not JSON");
}

const FORMAT_ERROR = "The AI returned a response that did not match the expected format.";

/**
 * Generate → parse → zod-validate. Retries malformed output; each exhausted batch can ask `onRetryLimit` for another.
 * Domain validation and fallbacks belong to the calling flow.
 */
export async function generateJson<T>(
  prompt: string,
  schema: ZodType<T>,
  jsonSchema: Record<string, unknown>,
  opts: GenerateOptions = {},
): Promise<Result<{ value: T; result: AiResult }>> {
  const perBatch = Math.max(1, opts.maxAttempts ?? 2);
  let attempts = 0;
  let batch = 1;
  let lastError = FORMAT_ERROR;
  for (;;) {
    for (let i = 0; i < perBatch; i++) {
      attempts += 1;
      const response = await send(prompt, opts, jsonSchema);
      if (!response.ok) return response; // transport/provider errors are not retried here
      try {
        let json: unknown;
        try {
          json = extractJson(response.value.text);
        } catch (e) {
          json = opts.recover?.(response.value.text);
          if (json === undefined) throw e;
        }
        const parsed = schema.safeParse(json);
        if (parsed.success) return ok({ value: parsed.data, result: response.value });
        lastError = parsed.error.issues[0]?.message ?? FORMAT_ERROR;
      } catch {
        lastError = "The response was not valid JSON.";
      }
    }
    const more = opts.onRetryLimit
      ? await opts.onRetryLimit({ stage: opts.operation ?? "ai-json", attempts, batch, error: lastError })
      : false;
    if (!more) return err(new AppError("UPSTREAM_ERROR", FORMAT_ERROR, { details: { attempts, lastError } }));
    batch += 1;
  }
}
