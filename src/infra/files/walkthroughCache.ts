import { isTauriRuntime } from "../ipc/client";
import type { FrameCache } from "../../services/walkthroughService";

const DIR = "walkthrough-cache";
const KEY = /^[0-9a-f]{64}$/;

/** In-memory cache (browser preview and tests). */
export function createMemoryFrameCache(): FrameCache {
  const m = new Map<string, Uint8Array>();
  return { get: async (k) => m.get(k) ?? null, set: async (k, v) => void m.set(k, v) };
}

/** Frames persisted under the app-local data folder, so an interrupted walkthrough resumes after a restart. */
export function createFrameCache(): FrameCache {
  if (!isTauriRuntime()) return createMemoryFrameCache();
  const path = (key: string) => `${DIR}/${key}.png`;
  return {
    async get(key) {
      if (!KEY.test(key)) return null;
      try {
        const fs = await import("@tauri-apps/plugin-fs");
        const base = { baseDir: fs.BaseDirectory.AppLocalData };
        if (!(await fs.exists(path(key), base))) return null;
        return await fs.readFile(path(key), base);
      } catch {
        return null; // a cache problem must never fail a run
      }
    },
    async set(key, bytes) {
      if (!KEY.test(key)) return;
      try {
        const fs = await import("@tauri-apps/plugin-fs");
        const base = { baseDir: fs.BaseDirectory.AppLocalData };
        await fs.mkdir(DIR, { ...base, recursive: true });
        await fs.writeFile(path(key), bytes, base);
      } catch {
        /* ignore: the frame is still returned to the caller */
      }
    },
  };
}
