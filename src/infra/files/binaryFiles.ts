import { isTauriRuntime } from "../ipc/client";

export type FileFilter = { name: string; extensions: string[] };

/**
 * Saves bytes through the native save dialog, or as a browser download under `vite dev`.
 * Returns the saved path (or file name), or null when the user cancelled the dialog.
 */
export async function saveBinaryFile(bytes: Uint8Array, suggestedName: string, filter: FileFilter, mimeType: string): Promise<string | null> {
  if (isTauriRuntime()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const path = await save({ defaultPath: suggestedName, filters: [filter] });
    if (!path) return null;
    const { writeFile } = await import("@tauri-apps/plugin-fs");
    await writeFile(path, bytes);
    return path;
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = suggestedName;
  anchor.click();
  URL.revokeObjectURL(url);
  return suggestedName;
}
