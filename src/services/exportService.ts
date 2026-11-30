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
