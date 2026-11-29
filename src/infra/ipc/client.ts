import { z, type ZodType } from "zod";
import { AppError, ERROR_CODES } from "../../domain/shared/errors";
import { fakeInvoke } from "./fake";

export { AppError };

const wireErrorSchema = z.object({
  code: z.enum(ERROR_CODES),
  message: z.string(),
  retryAfterSeconds: z.number().nullish(),
  details: z.record(z.string(), z.unknown()).nullish(),
});

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Turns anything thrown by `invoke` into an AppError. */
export function toAppError(raw: unknown): AppError {
  if (raw instanceof AppError) return raw;
  const parsed = wireErrorSchema.safeParse(raw);
  if (parsed.success) {
    const { code, message, retryAfterSeconds, details } = parsed.data;
    return new AppError(code, message, {
      retryAfterSeconds: retryAfterSeconds ?? undefined,
      details: details ?? undefined,
    });
  }
  const message = typeof raw === "string" ? raw : raw instanceof Error ? raw.message : "Unexpected error";
  return new AppError("IO", message);
}

type Invoker = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

async function tauriInvoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(cmd, args);
}

/** Calls a Rust command, zod-parses the response, and maps failures to AppError. */
export async function call<T>(
  cmd: string,
  args: Record<string, unknown> | undefined,
  schema: ZodType<T>,
  invoker: Invoker = isTauriRuntime() ? tauriInvoke : fakeInvoke,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await invoker(cmd, args);
  } catch (e) {
    throw toAppError(e);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError("VALIDATION", `Invalid response from ${cmd}`, {
      details: { issues: parsed.error.issues.map((i) => i.message) },
    });
  }
  return parsed.data;
}
