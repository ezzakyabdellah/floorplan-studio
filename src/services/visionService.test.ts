import { describe, expect, it, vi } from "vitest";
import type { PixelImage } from "../domain/vision/heuristic";
import type { VisionDebugEvent, VisionExtractionOptions } from "../domain/vision/types";
import { extractVectorsFromImage, type ImageSource, type VisionDeps } from "./visionService";

const file = new File(["x"], "plan.png", { type: "image/png" });
const baseOptions: VisionExtractionOptions = { threshold: 115, contrast: 100, invert: false, feetPer100Pixels: 10 };

/** 240×200 white page with a 4px black rectangle outline: an easy closed room for the heuristic vectorizer. */
function roomPixels(): PixelImage {
  const width = 240;
  const height = 200;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const dark = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 0;
  };
  for (let x = 20; x < 220; x += 1) {
    for (let t = 0; t < 4; t += 1) {
      dark(x, 20 + t);
      dark(x, 176 + t);
    }
  }
  for (let y = 20; y < 180; y += 1) {
    for (let t = 0; t < 4; t += 1) {
      dark(20 + t, y);
      dark(216 + t, y);
    }
  }
  return { width, height, data };
}

/** Two long wall boxes in the model's 640×640 space, [x1, y1, x2, y2, score, class]. */
function detectionOutputs() {
  const rows = [
    [60, 100, 560, 112, 0.95, 0],
    [60, 100, 72, 500, 0.95, 0],
  ];
  const attributes = 6;
  const count = 8;
  const data = new Float32Array(count * attributes);
  rows.forEach((row, i) => data.set(row, i * attributes));
  return { out: { data, dims: [1, count, attributes] } };
}

type Overrides = Partial<VisionDeps> & { available?: boolean; inferenceError?: Error };

function makeDeps(overrides: Overrides = {}) {
  const image: ImageSource = { naturalWidth: 640, naturalHeight: 640, element: {} as HTMLImageElement };
  const calls = { heuristic: 0, inference: 0 };
  const deps: VisionDeps = {
    env: () => ({}),
    checkAvailability: async (url) => (overrides.available === false ? { available: false, url, reason: `Vision model not found at ${url} (HTTP 404).` } : { available: true, url }),
    loadImage: async () => image,
    toPixels: () => {
      calls.heuristic += 1;
      return roomPixels();
    },
    renderInput: (_image, config) => new Uint8ClampedArray(config.inputSize * config.inputSize * 4),
    inference: {
      run: async () => {
        calls.inference += 1;
        if (overrides.inferenceError) throw overrides.inferenceError;
        return { inputName: "images", outputs: detectionOutputs() };
      },
    },
    yieldFn: async () => undefined,
    ...overrides,
  };
  return { deps, calls };
}

describe("extractVectorsFromImage", () => {
  it("runs the ONNX path when the model is available", async () => {
    const { deps, calls } = makeDeps();
    const events: VisionDebugEvent[] = [];
    const r = await extractVectorsFromImage(file, { ...baseOptions, debug: (e) => events.push(e) }, deps);
    if (!r.ok) throw r.error;
    expect(r.value.source).toBe("onnx");
    expect(r.value.fallbackReason).toBeUndefined();
    expect(r.value.modelUrl).toBe("/models/floorplan-layout.onnx");
    expect(r.value.walls.length).toBeGreaterThan(0);
    expect(r.value.pixelWidth).toBe(640);
    expect(calls).toEqual({ heuristic: 0, inference: 1 });
    expect(events.map((e) => e.stage)).toEqual(expect.arrayContaining(["availability", "input", "output", "plan"]));
  });

  it("preferHeuristic skips the model entirely", async () => {
    const { deps, calls } = makeDeps();
    const r = await extractVectorsFromImage(file, { ...baseOptions, preferHeuristic: true }, deps);
    if (!r.ok) throw r.error;
    expect(r.value.source).toBe("heuristic");
    expect(r.value.fallbackReason).toBe("Heuristic vectorizer selected.");
    expect(r.value.walls.length).toBeGreaterThanOrEqual(4);
    expect(calls.inference).toBe(0);
  });

  it("falls back to the heuristic when the model is missing, and says why", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { deps, calls } = makeDeps({ available: false });
    const r = await extractVectorsFromImage(file, baseOptions, deps);
    if (!r.ok) throw r.error;
    expect(r.value.source).toBe("heuristic");
    expect(r.value.fallbackReason).toBe("Vision model not found at /models/floorplan-layout.onnx (HTTP 404).");
    expect(calls.inference).toBe(0);
    warn.mockRestore();
  });

  it("reports a missing model instead of falling back when allowFallback is false", async () => {
    const { deps, calls } = makeDeps({ available: false });
    const r = await extractVectorsFromImage(file, { ...baseOptions, allowFallback: false }, deps);
    expect(!r.ok && r.error.code).toBe("NOT_CONFIGURED");
    expect(!r.ok && r.error.message).toContain("Vision model not found");
    expect(calls.heuristic).toBe(0);
  });

  it("falls back when inference fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { deps } = makeDeps({ inferenceError: new Error("wasm exploded") });
    const r = await extractVectorsFromImage(file, baseOptions, deps);
    if (!r.ok) throw r.error;
    expect(r.value.source).toBe("heuristic");
    expect(r.value.fallbackReason).toBe("ONNX inference failed: wasm exploded");
    warn.mockRestore();
  });

  it("surfaces an inference failure when allowFallback is false", async () => {
    const { deps, calls } = makeDeps({ inferenceError: new Error("wasm exploded") });
    const r = await extractVectorsFromImage(file, { ...baseOptions, allowFallback: false }, deps);
    expect(!r.ok && r.error.code).toBe("UPSTREAM_ERROR");
    expect(!r.ok && r.error.message).toBe("ONNX inference failed: wasm exploded");
    expect(calls.heuristic).toBe(0);
  });

  it("falls back when the model returns nothing usable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { deps } = makeDeps({
      inference: { run: async () => ({ inputName: "images", outputs: { out: { data: new Float32Array(48), dims: [1, 8, 6] } } }) },
    });
    const r = await extractVectorsFromImage(file, baseOptions, deps);
    if (!r.ok) throw r.error;
    expect(r.value.source).toBe("heuristic");
    expect(r.value.fallbackReason).toContain("no detectable walls");
    warn.mockRestore();
  });

  it("an abort during inference is a cancel, never a fallback", async () => {
    const controller = new AbortController();
    const { deps, calls } = makeDeps({
      inference: {
        run: async () => {
          controller.abort();
          throw new DOMException("cancelled", "AbortError");
        },
      },
    });
    const r = await extractVectorsFromImage(file, { ...baseOptions, signal: controller.signal }, deps);
    expect(!r.ok && r.error.code).toBe("CANCELLED");
    expect(calls.heuristic).toBe(0);
  });

  it("an already-aborted signal does no work", async () => {
    const controller = new AbortController();
    controller.abort();
    const { deps, calls } = makeDeps();
    const r = await extractVectorsFromImage(file, { ...baseOptions, signal: controller.signal }, deps);
    expect(!r.ok && r.error.code).toBe("CANCELLED");
    expect(calls).toEqual({ heuristic: 0, inference: 0 });
  });

  it("reports a heuristic failure (no wall lines) as a validation error", async () => {
    const blank: PixelImage = { width: 100, height: 100, data: new Uint8ClampedArray(100 * 100 * 4).fill(255) };
    const { deps } = makeDeps({ toPixels: () => blank });
    const r = await extractVectorsFromImage(file, { ...baseOptions, preferHeuristic: true }, deps);
    expect(!r.ok && r.error.code).toBe("VALIDATION");
    expect(!r.ok && r.error.message).toContain("No wall lines were detected");
  });

  it("honours the model preset and URL from the environment", async () => {
    const urls: string[] = [];
    const { deps } = makeDeps({
      env: () => ({ preset: "openbim", modelUrl: "/models/custom.onnx" }),
      inference: {
        run: async (url, _values, dims) => {
          urls.push(`${url}:${dims.join("x")}`);
          return { inputName: "images", outputs: detectionOutputs() };
        },
      },
    });
    const r = await extractVectorsFromImage(file, baseOptions, deps);
    expect(r.ok).toBe(true);
    expect(urls).toEqual(["/models/custom.onnx:1x3x512x512"]);
  });
});
