import { AppError } from "../../domain/shared/errors";
import { aiHandlers, resetFakeAi } from "./fakeAi";
import { inspectionHandlers, resetFakeInspections } from "./fakeInspections";
import { projectHandlers, resetFakeProjects } from "./fakeProjects";
import { DEFAULT_SETTINGS, settingsSchema, type SecretsStatus } from "../../domain/settings/settings.schema";

type Handler = (args?: Record<string, unknown>) => unknown;

/** In-memory adapter used when not running inside Tauri (vite dev + vitest). */
let settings: Record<string, unknown> = { ...DEFAULT_SETTINGS };
let geminiKeySet = false;

export function resetFakes(): void {
  settings = { ...DEFAULT_SETTINGS };
  geminiKeySet = false;
  resetFakeProjects();
  resetFakeInspections();
  resetFakeAi();
}

const secretsStatus = (): SecretsStatus => ({
  geminiConfigured: geminiKeySet,
  source: geminiKeySet ? "keyring" : "none",
});

const handlers = new Map<string, Handler>([
  ...Object.entries(projectHandlers),
  ...Object.entries(inspectionHandlers),
  ...Object.entries(aiHandlers),
  ["app_info", () => ({ version: "0.1.0-dev", dbPath: "(in-memory)", schemaVersion: 1 })],
  ["startup_error", () => null],
  ["settings_get_all", () => ({ ...settings })],
  [
    "settings_set",
    (args) => {
      const key = String(args?.key);
      const next = { ...settings, [key]: args?.value };
      if (!(key in settings) || !settingsSchema.safeParse(next).success) {
        throw new AppError("VALIDATION", `Invalid value for setting "${key}".`);
      }
      settings = next;
      return { ...settings };
    },
  ],
  [
    "settings_import_legacy",
    () => {
      settings = { ...settings, "migration.localStorageV1": true };
      return { ...settings };
    },
  ],
  ["secrets_status", secretsStatus],
  [
    "secrets_set_gemini_key",
    (args) => {
      if (!String(args?.key ?? "").trim()) throw new AppError("VALIDATION", "Enter a valid Gemini API key.");
      geminiKeySet = true;
      return secretsStatus();
    },
  ],
  [
    "secrets_clear_gemini_key",
    () => {
      geminiKeySet = false;
      return secretsStatus();
    },
  ],
]);

export function registerFake(cmd: string, handler: Handler): void {
  handlers.set(cmd, handler);
}

export async function fakeInvoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  const handler = handlers.get(cmd);
  if (!handler) throw new AppError("NOT_FOUND", `No fake handler for command "${cmd}"`);
  return handler(args);
}
