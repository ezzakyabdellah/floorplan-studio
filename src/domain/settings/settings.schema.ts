import { z } from "zod";

export const settingsSchema = z.object({
  "floorplan.displayUnit": z.enum(["ft", "in", "mm", "cm", "m"]),
  "floorplan.showFurniture": z.boolean(),
  "floorplan.environment": z.enum(["sunny", "night"]),
  "floorplan.furnitureScaleFactor": z.number().min(0.1).max(3),
  "ai.providerPreference": z.enum(["auto", "gemini", "ollama"]),
  "ai.geminiModel": z.string().min(1),
  "ai.geminiFastModel": z.string().min(1),
  /** Empty = choose automatically from the installed local models. */
  "ai.ollamaModel": z.string().max(200),
  "migration.localStorageV1": z.boolean(),
  "migration.aiLogV1": z.boolean(),
});

export type Settings = z.infer<typeof settingsSchema>;
export type SettingKey = keyof Settings;

export const DEFAULT_SETTINGS: Settings = {
  "floorplan.displayUnit": "ft",
  "floorplan.showFurniture": true,
  "floorplan.environment": "sunny",
  "floorplan.furnitureScaleFactor": 1,
  "ai.providerPreference": "auto",
  "ai.geminiModel": "gemini-4-hydrogen",
  "ai.geminiFastModel": "gemini-3.5-flash-lite",
  "ai.ollamaModel": "",
  "migration.localStorageV1": false,
  "migration.aiLogV1": false,
};

export const secretsStatusSchema = z.object({
  geminiConfigured: z.boolean(),
  source: z.enum(["env", "keyring", "none"]),
});
export type SecretsStatus = z.infer<typeof secretsStatusSchema>;

/** Gemini is required only when the user explicitly prefers it. */
export function shouldWarnGeminiMissing(settings: Settings, secrets: SecretsStatus): boolean {
  return settings["ai.providerPreference"] === "gemini" && !secrets.geminiConfigured;
}
