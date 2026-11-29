import { call } from "./client";
import {
  secretsStatusSchema,
  settingsSchema,
  type SettingKey,
  type Settings,
} from "../../domain/settings/settings.schema";

export const settingsGetAll = () => call("settings_get_all", undefined, settingsSchema);

export const settingsSet = <K extends SettingKey>(key: K, value: Settings[K]) =>
  call("settings_set", { key, value }, settingsSchema);

export const settingsImportLegacy = (prefs: Record<string, string>) =>
  call("settings_import_legacy", { prefs }, settingsSchema);

export const secretsStatus = () => call("secrets_status", undefined, secretsStatusSchema);
/** Write-only: the key is never read back over IPC. */
export const secretsSetGeminiKey = (key: string) => call("secrets_set_gemini_key", { key }, secretsStatusSchema);
export const secretsClearGeminiKey = () => call("secrets_clear_gemini_key", undefined, secretsStatusSchema);
