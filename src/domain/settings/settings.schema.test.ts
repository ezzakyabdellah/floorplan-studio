import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, settingsSchema, shouldWarnGeminiMissing } from "./settings.schema";

describe("settings", () => {
  it("defaults satisfy the schema", () => {
    expect(settingsSchema.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });
  it("rejects out-of-range scale", () => {
    expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, "floorplan.furnitureScaleFactor": 4 }).success).toBe(false);
  });
  it("warns only when gemini is preferred and missing", () => {
    const none = { geminiConfigured: false, source: "none" as const };
    const ok = { geminiConfigured: true, source: "env" as const };
    const gem = { ...DEFAULT_SETTINGS, "ai.providerPreference": "gemini" as const };
    expect(shouldWarnGeminiMissing(gem, none)).toBe(true);
    expect(shouldWarnGeminiMissing(gem, ok)).toBe(false);
    expect(shouldWarnGeminiMissing(DEFAULT_SETTINGS, none)).toBe(false);
  });
});
