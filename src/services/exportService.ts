import { AppError } from "../domain/shared/errors";
import { err, ok, type Result } from "../domain/shared/result";
import { saveBinaryFile } from "../infra/files/binaryFiles";
import { toAppError } from "../infra/ipc/client";

/** The slice of a canvas this needs; lets tests pass a fake. */
export type CaptureSource = Pick<HTMLCanvasElement, "toBlob">;

export type SaveBytes = typeof saveBinaryFile;

const PNG_FILTER = { name: "PNG image", extensions: ["png"] };

/**
 * Captures a canvas as a PNG and saves it. The WebGL context must have been created with
 * `preserveDrawingBuffer` (or be rendered immediately before), otherwise the capture is blank.
 * Returns the saved path/name, or null if the user cancelled the save dialog (not an error).
 */
export async function savePng(canvas: CaptureSource, filename: string, save: SaveBytes = saveBinaryFile): Promise<Result<string | null>> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return err(new AppError("IO", "Could not capture the 3D viewport."));
  try {
    return ok(await save(new Uint8Array(await blob.arrayBuffer()), filename, PNG_FILTER, "image/png"));
  } catch (e) {
    return err(toAppError(e));
  }
}

export type ExportExtension = "csv" | "svg" | "dxf" | "stl" | "pdf";

const FILE_TYPES: Record<ExportExtension, { mime: string; label: string }> = {
  csv: { mime: "text/csv;charset=utf-8", label: "CSV file" },
  dxf: { mime: "application/dxf", label: "DXF file" },
  svg: { mime: "image/svg+xml;charset=utf-8", label: "Scalable Vector Graphics" },
  stl: { mime: "model/stl", label: "STL file" },
  pdf: { mime: "application/pdf", label: "PDF file" },
};

/**
 * Saves a generated text or binary file (CSV, DXF, STL, PDF). Shared by materials, shop drawings and CAD export.
 * Returns the saved path or file name, or null if the user cancelled the dialog (not an error).
 */
export async function saveFile(
  filename: string,
  extension: ExportExtension,
  data: string | Uint8Array,
  save: SaveBytes = saveBinaryFile,
): Promise<Result<string | null>> {
  const { mime, label } = FILE_TYPES[extension];
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  try {
    return ok(await save(bytes, filename, { name: label, extensions: [extension] }, mime));
  } catch (e) {
    return err(toAppError(e));
  }
}
