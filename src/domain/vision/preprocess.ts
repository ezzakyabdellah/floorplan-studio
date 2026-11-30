import { type ImageTransform, VISION_INPUT_SIZE, type VisionModelConfig } from "./types";
import { throwIfAborted } from "./utils";

export function letterboxTransform(
  width: number,
  height: number,
  inputSize = VISION_INPUT_SIZE,
): ImageTransform {
  const scale = Math.min(
    inputSize / Math.max(1, width),
    inputSize / Math.max(1, height),
  );

  return {
    imageWidth: width,
    imageHeight: height,
    scale,
    padX: (inputSize - width * scale) / 2,
    padY: (inputSize - height * scale) / 2,
  };
}

export function scaleX(transform: ImageTransform) {
  return transform.scaleX ?? transform.scale;
}

export function scaleY(transform: ImageTransform) {
  return transform.scaleY ?? transform.scale;
}

export function stretchTransform(
  width: number,
  height: number,
  inputSize = VISION_INPUT_SIZE,
): ImageTransform {
  const sx = inputSize / Math.max(1, width);
  const sy = inputSize / Math.max(1, height);
  return {
    imageWidth: width,
    imageHeight: height,
    scale: Math.min(sx, sy),
    scaleX: sx,
    scaleY: sy,
    padX: 0,
    padY: 0,
  };
}

export function modelToImageX(x: number, transform: ImageTransform) {
  return (x - transform.padX) / scaleX(transform);
}

export function modelToImageY(y: number, transform: ImageTransform) {
  return (y - transform.padY) / scaleY(transform);
}

// Convert an interleaved 640x640 RGB/RGBA buffer into a normalized CHW tensor.
export function planarFloat32FromPixels(
  pixels: ArrayLike<number>,
  channels: 3 | 4,
  size = VISION_INPUT_SIZE,
  signal?: AbortSignal,
): Float32Array {
  const plane = size * size;
  const values = new Float32Array(plane * 3);

  for (let index = 0; index < plane; index += 1) {
    const pixel = index * channels;
    values[index] = Number(pixels[pixel]) / 255;
    values[plane + index] = Number(pixels[pixel + 1]) / 255;
    values[plane * 2 + index] = Number(pixels[pixel + 2]) / 255;
    if ((index & 65535) === 0) throwIfAborted(signal);
  }

  return values;
}

export function normalizeChw(
  values: Float32Array,
  normalization: VisionModelConfig["normalization"],
): Float32Array {
  if (normalization === "unit") return values;

  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  const plane = values.length / 3;

  for (let channel = 0; channel < 3; channel += 1) {
    const offset = channel * plane;
    for (let index = 0; index < plane; index += 1) {
      values[offset + index] =
        (values[offset + index] - mean[channel]) / std[channel];
    }
  }

  return values;
}

export function tensorStats(data: Float32Array | Uint8Array | number[]) {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < data.length; index += 1) {
    const value = Number(data[index]);
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { min, max };
}

export function readTensorValue(
  data: Float32Array | Uint8Array | number[],
  index: number,
) {
  return Number(data[index]);
}

/** Where the source image lands inside the model's square input (letterbox or stretch). */
export function modelInputTransform(config: VisionModelConfig, width: number, height: number): ImageTransform {
  return config.resizeMode === "stretch"
    ? stretchTransform(width, height, config.inputSize)
    : letterboxTransform(width, height, config.inputSize);
}

/** RGBA pixels of the already-rendered square input → the normalized CHW float tensor data. */
export function inputValuesFromRgba(rgba: ArrayLike<number>, config: VisionModelConfig, signal?: AbortSignal): Float32Array {
  return normalizeChw(planarFloat32FromPixels(rgba, 4, config.inputSize, signal), config.normalization);
}
