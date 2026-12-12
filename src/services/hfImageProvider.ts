import { AppError } from "../domain/shared/errors";
import { createId } from "../domain/shared/ids";
import { err, ok, type Result } from "../domain/shared/result";
import { toAppError } from "../infra/ipc/client";
import * as ipc from "../infra/ipc/image";
import { aiCancel } from "../infra/ipc/ai";
import type { ImageProvider, ImageRequest } from "./walkthroughService";

/**
 * Z-Image-Turbo through Hugging Face Inference Providers (fal-ai). The price is an estimate: the API does not
 * report cost, and fal bills this model per megapixel (about $0.005/MP at the time of writing).
 */
export type { HfStatus } from "../infra/ipc/image";

export const HF_MODEL = "Z-Image-Turbo (HF Space)";
export const HF_ESTIMATED_COST_USD = 0; // free: runs on the Space's ZeroGPU quota

export type HfProviderOptions = { width?: number; height?: number; timeoutMs?: number };
export type ImageBackendId = ipc.ImageBackend;

export const GEMINI_IMAGE_MODEL = "gemini-2.5-flash-image";
export const GEMINI_ESTIMATED_COST_USD = 0.039;

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function encodeBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Both backends go through the same Rust command; only the backend id, model label and cost differ. */
export function createImageProvider(backend: ImageBackendId, options: HfProviderOptions = {}): ImageProvider {
  const width = options.width ?? 1024;
  const height = options.height ?? 768;
  const gemini = backend === "gemini";
  return {
    id: backend,
    model: gemini ? GEMINI_IMAGE_MODEL : HF_MODEL,
    estimatedCostUsd: gemini ? GEMINI_ESTIMATED_COST_USD : HF_ESTIMATED_COST_USD,
    // Z-Image-Turbo is text-to-image only; Gemini takes the layout reference (and the previous frame) as input.
    acceptsReferences: gemini,
    async generate(req: ImageRequest): Promise<Result<Uint8Array>> {
      if (req.signal?.aborted) return err(new AppError("CANCELLED", "The image request was cancelled."));
      const requestId = createId();
      const onAbort = () => void aiCancel(requestId).catch(() => undefined);
      req.signal?.addEventListener("abort", onAbort);
      try {
        const res = await ipc.aiGenerateImage({
          requestId,
          backend,
          prompt: req.prompt,
          references: gemini ? req.references.map(encodeBase64) : [],
          width,
          height,
          timeoutMs: options.timeoutMs,
        });
        return ok(decodeBase64(res.dataBase64));
      } catch (e) {
        return err(toAppError(e));
      } finally {
        req.signal?.removeEventListener("abort", onAbort);
      }
    },
  };
}

export const createHfImageProvider = (options: HfProviderOptions = {}) => createImageProvider("huggingface", options);

export const loadHfStatus = async () => {
  try {
    return ok(await ipc.hfStatus());
  } catch (e) {
    return err(toAppError(e));
  }
};
export const saveHfToken = async (token: string) => {
  if (!token.trim()) return err(new AppError("VALIDATION", "Enter a valid Hugging Face access token."));
  try {
    return ok(await ipc.hfSetToken(token));
  } catch (e) {
    return err(toAppError(e));
  }
};
export const clearHfToken = async () => {
  try {
    return ok(await ipc.hfClearToken());
  } catch (e) {
    return err(toAppError(e));
  }
};
