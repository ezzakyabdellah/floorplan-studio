import { AppError } from "../domain/shared/errors";
import { err, ok, type Result } from "../domain/shared/result";
import type { SecretsStatus, SettingKey, Settings } from "../domain/settings/settings.schema";
import * as ipc from "../infra/ipc/settings";
import { toAppError } from "../infra/ipc/client";
import { readLegacyPrefs } from "../infra/storage/legacyPrefs";
import { openExternalUrl } from "../infra/system/openUrl";

async function wrap<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await fn());
  } catch (e) {
    return err(toAppError(e));
  }
}

/** Loads settings, importing legacy localStorage preferences first (idempotent in Rust). */
export const loadSettings = () =>
  wrap(async () => {
    const prefs = readLegacyPrefs();
    if (Object.keys(prefs).length > 0) return ipc.settingsImportLegacy(prefs);
    return ipc.settingsGetAll();
  });

export const updateSetting = <K extends SettingKey>(key: K, value: Settings[K]) =>
  wrap(() => ipc.settingsSet(key, value));

export const loadSecretsStatus = () => wrap(() => ipc.secretsStatus());

export const saveGeminiKey = (key: string): Promise<Result<SecretsStatus>> => {
  if (!key.trim()) return Promise.resolve(err(new AppError("VALIDATION", "Enter a valid Gemini API key.")));
  return wrap(() => ipc.secretsSetGeminiKey(key));
};

export const clearGeminiKey = () => wrap(() => ipc.secretsClearGeminiKey());

export const OLLAMA_DOWNLOAD_URL = "https://ollama.com/download";
export const openOllamaDownload = () => wrap(() => openExternalUrl(OLLAMA_DOWNLOAD_URL));
