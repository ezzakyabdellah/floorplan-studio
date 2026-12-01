import { err, ok, type Result } from "../../domain/shared/result";
import { AppError } from "../../domain/shared/errors";
import { LEGACY_AI_LOG_KEY, type AiLogEntry } from "../../domain/ai/ai.schema";
import * as ipc from "../../infra/ipc/ai";
import { isTauriRuntime, toAppError } from "../../infra/ipc/client";
import { chooseSavePath } from "../../infra/files/pickPath";
import { saveTextFile } from "../../infra/files/sceneFiles";

async function wrap<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await fn());
  } catch (e) {
    return err(toAppError(e));
  }
}

export const loadAiStatus = () => wrap(() => ipc.aiStatus());

/** Selectable models of both providers. Failures are reported per provider inside the catalog. */
export const loadModelCatalog = () => wrap(() => ipc.aiListModels());

export const listAiLog = (limit = 100, before?: number) => wrap(() => ipc.aiLogList(limit, before));

const toJsonl = (entries: AiLogEntry[]) => entries.map((e) => JSON.stringify(e)).join("\n") + (entries.length ? "\n" : "");

/** Native: Rust writes the file chosen in the save dialog. Browser preview: downloads the newest entries. */
export const exportAiLog = (): Promise<Result<string | null>> =>
  wrap(async () => {
    if (isTauriRuntime()) {
      const path = await chooseSavePath("ai-log.jsonl", "AI activity log", ["jsonl"]);
      if (!path) return null;
      await ipc.aiLogExport(path);
      return path;
    }
    const entries = await ipc.aiLogList(500);
    if (entries.length === 0) throw new AppError("VALIDATION", "There are no AI log entries to export yet.");
    return saveTextFile(toJsonl([...entries].reverse()), "ai-log.jsonl");
  });

/** Runs at startup. The legacy file is read by Rust; the WebView contributes its localStorage copy. */
export const importLegacyAiLog = () =>
  wrap(async () => {
    let text: string | null = null;
    try {
      text = localStorage.getItem(LEGACY_AI_LOG_KEY);
    } catch {
      // storage unavailable
    }
    return ipc.aiLogImportLegacy(text);
  });
