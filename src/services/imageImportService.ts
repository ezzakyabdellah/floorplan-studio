import type { ImageVectorOptions, PreviewStats } from "../domain/vision/types";
import { loadImageFromFile, renderBlueprintPreview } from "../infra/files/imageLoader";
import { checkVisionModel, visionModelUrl } from "./visionService";

export { checkVisionModel, visionModelUrl };
export { extractVectorsFromImage } from "./visionService";
export { debugVisionPipeline } from "./visionDebug";

/** A decoded image the importer can preview. Opaque to the UI. */
export type LoadedImage = HTMLImageElement;

export const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg"];

export const loadImage = (file: File): Promise<LoadedImage> => loadImageFromFile(file);

export const renderPreview = (image: LoadedImage, options: ImageVectorOptions, canvas: HTMLCanvasElement, maxDimension = 760): Promise<PreviewStats> =>
  renderBlueprintPreview(image, options, canvas, maxDimension);

/** The imported plan is named after the file (without its extension), or "Blueprint Import". */
export function importName(file: Pick<File, "name">): string {
  return file.name.replace(/\.[^.]+$/, "").trim() || "Blueprint Import";
}
