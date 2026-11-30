import type { VisionEnv } from "../../domain/vision/modelConfig";
import type { VisionModelAvailability } from "../../domain/vision/types";

/** Build-time model selection (`VITE_FLOORPLAN_MODEL`, `VITE_FLOORPLAN_ONNX_MODEL`). */
export function visionEnv(): VisionEnv {
  return {
    preset: import.meta.env.VITE_FLOORPLAN_MODEL as string | undefined,
    modelUrl: import.meta.env.VITE_FLOORPLAN_ONNX_MODEL as string | undefined,
  };
}

const message = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

/** The model is optional so the app still works without the weights. A ranged GET avoids downloading them twice. */
export async function probeModel(url: string, fetchImpl: typeof fetch = fetch): Promise<VisionModelAvailability> {
  try {
    const response = await fetchImpl(url, { method: "GET", headers: { Range: "bytes=0-0" }, cache: "no-store" });
    await response.body?.cancel();
    if (!response.ok) return { available: false, url, reason: `Vision model not found at ${url} (HTTP ${response.status}).` };
    if ((response.headers.get("content-type") ?? "").includes("text/html")) {
      return { available: false, url, reason: `Vision model not found at ${url}.` };
    }
    return { available: true, url };
  } catch (error) {
    return { available: false, url, reason: message(error, "Could not check for the local vision model.") };
  }
}

let cached: Promise<VisionModelAvailability> | null = null;

export function checkModelAvailability(url: string, force = false): Promise<VisionModelAvailability> {
  if (force || !cached) cached = probeModel(url);
  return cached;
}
