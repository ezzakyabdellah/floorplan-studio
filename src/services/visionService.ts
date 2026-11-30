import { AppError, DomainError } from "../domain/shared/errors";
import { err, ok, type Result } from "../domain/shared/result";
import { vectorizeFromPixels, type PixelImage, type YieldFn } from "../domain/vision/heuristic";
import { resolveVisionModelConfig, type VisionEnv } from "../domain/vision/modelConfig";
import { processVisionOutputs } from "../domain/vision/pipeline";
import { inputValuesFromRgba, modelInputTransform } from "../domain/vision/preprocess";
import { tensorStats } from "../domain/vision/preprocess";
import type {
  VisionExtractionOptions,
  VisionExtractionResult,
  VisionModelAvailability,
  VisionModelConfig,
  VisionOutputMap,
  ImageTransform,
} from "../domain/vision/types";
import { clamp, errorMessage, emitDebug, throwIfAborted } from "../domain/vision/utils";
import { imageToPixels, loadImageFromFile, renderModelInput, yieldToBrowser } from "../infra/files/imageLoader";
import { createBrowserInferenceClient, type InferenceClient } from "../infra/onnx/inferenceClient";
import { checkModelAvailability, visionEnv } from "../infra/onnx/modelProbe";

/** The browser/ONNX edges, injectable so the fallback and abort rules can be tested without a DOM or a model. */
export type VisionDeps = {
  env: () => VisionEnv;
  checkAvailability: (url: string, force?: boolean) => Promise<VisionModelAvailability>;
  loadImage: (file: File) => Promise<ImageSource>;
  toPixels: (image: ImageSource, maxDimension: number) => PixelImage;
  renderInput: (image: ImageSource, config: VisionModelConfig, transform: ImageTransform) => ArrayLike<number>;
  inference: Pick<InferenceClient, "run">;
  yieldFn: YieldFn;
};

/** What the pipeline needs from a decoded image. */
export type ImageSource = { naturalWidth: number; naturalHeight: number; element: HTMLImageElement };

let inference: InferenceClient | null = null;

export const browserDeps: VisionDeps = {
  env: visionEnv,
  checkAvailability: checkModelAvailability,
  loadImage: async (file) => {
    const element = await loadImageFromFile(file);
    return { naturalWidth: element.naturalWidth, naturalHeight: element.naturalHeight, element };
  },
  toPixels: (image, maxDimension) => imageToPixels(image.element, maxDimension),
  renderInput: (image, config, transform) => renderModelInput(image.element, config, transform),
  inference: {
    run: (...args) => (inference ??= createBrowserInferenceClient()).run(...args),
  },
  yieldFn: yieldToBrowser,
};

const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

async function heuristic(file: File, options: VisionExtractionOptions, deps: VisionDeps, reason: string, startedAt: number, modelUrl: string): Promise<VisionExtractionResult> {
  throwIfAborted(options.signal);
  await deps.yieldFn();
  const image = await deps.loadImage(file);
  const plan = await vectorizeFromPixels(deps.toPixels(image, options.maxDimension ?? 1400), options, deps.yieldFn);
  throwIfAborted(options.signal);
  return { ...plan, source: "heuristic", modelUrl, inferenceMs: Math.max(0, performance.now() - startedAt), fallbackReason: reason };
}

async function onnx(file: File, options: VisionExtractionOptions, deps: VisionDeps, config: VisionModelConfig, startedAt: number): Promise<VisionExtractionResult> {
  throwIfAborted(options.signal);
  const image = await deps.loadImage(file);
  const transform = modelInputTransform(config, image.naturalWidth, image.naturalHeight);
  const values = inputValuesFromRgba(deps.renderInput(image, config, transform), config, options.signal);
  const dims = [1, 3, config.inputSize, config.inputSize];
  const stats = tensorStats(values);

  const { inputName, outputs } = await deps.inference.run(config.url, values, dims, options.signal);
  throwIfAborted(options.signal);
  emitDebug(options.debug, { stage: "input", inputName, dims, transform, stats });

  const feetPerPixel = clamp(options.feetPer100Pixels, 1, 100) / 100;
  const { plan } = processVisionOutputs(outputs as VisionOutputMap, transform, feetPerPixel, {
    debug: options.debug,
    signal: options.signal,
    classRoles: config.classRoles,
  });

  return {
    ...plan,
    pixelWidth: image.naturalWidth,
    pixelHeight: image.naturalHeight,
    segmentCount: plan.walls.length,
    openingCount: plan.openings.length,
    source: "onnx",
    modelUrl: config.url,
    inferenceMs: Math.max(0, performance.now() - startedAt),
  };
}

/**
 * Converts a floor-plan image to walls and openings on this machine. ONNX first, heuristic fallback.
 * Cancelling always cancels (never falls back); with `allowFallback: false` failures are reported as-is.
 */
async function extract(file: File, options: VisionExtractionOptions, deps: VisionDeps): Promise<VisionExtractionResult> {
  const startedAt = performance.now();
  const config = resolveVisionModelConfig(deps.env());

  if (options.preferHeuristic) return heuristic(file, options, deps, "Heuristic vectorizer selected.", startedAt, config.url);

  const allowFallback = options.allowFallback !== false;
  const availability = await deps.checkAvailability(config.url);
  emitDebug(options.debug, { stage: "availability", availability });

  if (!availability.available) {
    const reason = availability.reason ?? "Local ONNX vision model is not available.";
    if (!allowFallback) throw new AppError("NOT_CONFIGURED", reason);
    console.warn(`[vision] ${reason} Falling back to the heuristic vectorizer.`);
    return heuristic(file, options, deps, reason, startedAt, config.url);
  }

  try {
    return await onnx(file, options, deps, config, startedAt);
  } catch (error) {
    if (isAbort(error)) throw error;
    const reason = `ONNX inference failed: ${errorMessage(error, "unknown error")}`;
    if (!allowFallback) throw new AppError("UPSTREAM_ERROR", reason);
    console.warn(`[vision] ${reason} Falling back to the heuristic vectorizer.`);
    return heuristic(file, options, deps, reason, startedAt, config.url);
  }
}

export async function extractVectorsFromImage(
  file: File,
  options: VisionExtractionOptions,
  deps: VisionDeps = browserDeps,
): Promise<Result<VisionExtractionResult>> {
  try {
    return ok(await extract(file, options, deps));
  } catch (error) {
    if (isAbort(error)) return err(new AppError("CANCELLED", "Vision extraction was cancelled."));
    if (error instanceof AppError) return err(error);
    if (error instanceof DomainError) return err(error.toAppError());
    return err(new AppError("VALIDATION", errorMessage(error, "Could not convert that blueprint.")));
  }
}

export const checkVisionModel = (force = false) => {
  const config = resolveVisionModelConfig(visionEnv());
  return checkModelAvailability(config.url, force);
};

export const visionModelUrl = () => resolveVisionModelConfig(visionEnv()).url;

/** Frees the inference worker (and its cached model session). */
export function disposeVision(): void {
  inference?.dispose();
  inference = null;
}
