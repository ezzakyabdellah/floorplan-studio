import { isTauriRuntime } from "../ipc/client";

const FILTERS = [{ name: "FloorPlan Studio Scene", extensions: ["json"] }];
const TEXT_FILTERS = [{ name: "FloorPlan Studio plan text", extensions: ["plan", "txt"] }];

export type TextFileKind = "json" | "plan";

function browserDownload(filename: string, contents: string, kind: TextFileKind) {
  const blob = new Blob([contents], { type: kind === "json" ? "application/json" : "text/plain" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Saves text via the native dialog, or a browser download under `vite dev`. Returns null if cancelled. */
export async function saveTextFile(contents: string, suggestedName: string, kind: TextFileKind = "json"): Promise<string | null> {
  if (isTauriRuntime()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const path = await save({ defaultPath: suggestedName, filters: kind === "json" ? FILTERS : TEXT_FILTERS });
    if (!path) return null;
    const { writeTextFile } = await import("@tauri-apps/plugin-fs");
    await writeTextFile(path, contents);
    return path;
  }
  browserDownload(suggestedName, contents, kind);
  return suggestedName;
}

/** Returns the chosen file's text, or null if cancelled. */
export async function openTextFile(kind: TextFileKind = "json"): Promise<string | null> {
  if (isTauriRuntime()) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const path = await open({ multiple: false, directory: false, filters: kind === "json" ? FILTERS : TEXT_FILTERS });
    if (!path || Array.isArray(path)) return null;
    const { readTextFile } = await import("@tauri-apps/plugin-fs");
    return readTextFile(path);
  }
  return new Promise<string | null>((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = kind === "json" ? "application/json,.json" : ".plan,.txt,text/plain";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      file.text().then(resolve, reject);
    };
    input.addEventListener("cancel", () => resolve(null), { once: true });
    input.click();
  });
}
