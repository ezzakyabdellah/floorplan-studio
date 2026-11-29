import { isTauriRuntime } from "../ipc/client";

/** Native save-path dialog. Returns null when cancelled, or when running in a browser (no filesystem paths there). */
export async function chooseSavePath(defaultPath: string, filterName: string, extensions: string[]): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const { save } = await import("@tauri-apps/plugin-dialog");
  return save({ defaultPath, filters: [{ name: filterName, extensions }] });
}
