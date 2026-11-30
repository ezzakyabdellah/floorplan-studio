import { type VisionDebugEvent, type VisionExtractionOptions } from "./types";

export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) {
    throw new DOMException("Vision extraction was cancelled.", "AbortError");
  }
};

export function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function emitDebug(
  debug: VisionExtractionOptions["debug"],
  event: VisionDebugEvent,
) {
  if (!debug) return;
  try {
    debug(event);
  } catch {
    // Debug logging must never break extraction.
  }
}
