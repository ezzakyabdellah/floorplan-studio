import { buildWallMask, type PixelImage } from "../../domain/vision/heuristic";
import type { ImageTransform, ImageVectorOptions, PreviewStats, VisionModelConfig } from "../../domain/vision/types";

/** Lets long loops hand control back to the browser so the page stays responsive. */
export const yieldToBrowser = () => new Promise<void>((resolve) => window.setTimeout(resolve, 0));

export function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read that image file."));
    };
    image.src = url;
  });
}

function context2d(canvas: HTMLCanvasElement, willReadFrequently = false) {
  const ctx = canvas.getContext("2d", willReadFrequently ? { willReadFrequently: true } : undefined);
  if (!ctx) throw new Error("Canvas 2D is not available.");
  return ctx;
}

/** Decodes an image to RGBA pixels, downscaled so its longer side is at most `maxDimension`. */
export function imageToPixels(image: HTMLImageElement, maxDimension: number): PixelImage {
  const ratio = Math.min(1, maxDimension / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * ratio));
  const height = Math.max(1, Math.round(image.height * ratio));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = context2d(canvas, true);
  ctx.drawImage(image, 0, 0, width, height);
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/** Draws the image into the model's square input (letterboxed with padding, or stretched) and returns its RGBA pixels. */
export function renderModelInput(image: HTMLImageElement, config: VisionModelConfig, transform: ImageTransform): Uint8ClampedArray {
  const size = config.inputSize;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = context2d(canvas, true);
  if (config.resizeMode === "stretch") {
    ctx.drawImage(image, 0, 0, size, size);
  } else {
    const [r, g, b] = config.padding;
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(image, transform.padX, transform.padY, image.naturalWidth * transform.scale, image.naturalHeight * transform.scale);
  }
  return ctx.getImageData(0, 0, size, size).data;
}

/** Paints the detected wall mask over a dimmed copy of the image, for the importer's live preview. */
export async function renderBlueprintPreview(
  image: HTMLImageElement,
  options: ImageVectorOptions,
  canvas: HTMLCanvasElement,
  maxDimension = 760,
): Promise<PreviewStats> {
  const prepared = imageToPixels(image, maxDimension);
  const mask = await buildWallMask(prepared, options, yieldToBrowser);
  canvas.width = prepared.width;
  canvas.height = prepared.height;
  const ctx = context2d(canvas);
  const output = ctx.createImageData(prepared.width, prepared.height);
  const source = prepared.data;
  let wallPixels = 0;

  for (let index = 0; index < mask.length; index += 1) {
    const pixel = index * 4;
    if (mask[index]) {
      output.data[pixel] = 125;
      output.data[pixel + 1] = 211;
      output.data[pixel + 2] = 252;
      output.data[pixel + 3] = 255;
      wallPixels += 1;
    } else {
      const gray = Math.round((0.299 * source[pixel] + 0.587 * source[pixel + 1] + 0.114 * source[pixel + 2]) * 0.16);
      output.data[pixel] = gray;
      output.data[pixel + 1] = gray + 2;
      output.data[pixel + 2] = gray + 4;
      output.data[pixel + 3] = 255;
    }
  }

  ctx.putImageData(output, 0, 0);
  return { width: prepared.width, height: prepared.height, wallPixels };
}
