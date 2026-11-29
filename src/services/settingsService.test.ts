import { beforeEach, describe, expect, it } from "vitest";
import { resetFakes } from "../infra/ipc/fake";
import {
  clearGeminiKey,
  loadSecretsStatus,
  loadSettings,
  saveGeminiKey,
  updateSetting,
} from "./settingsService";

beforeEach(() => resetFakes());

describe("settingsService", () => {
  it("loads defaults and updates a setting", async () => {
    const r = await loadSettings();
    expect(r.ok && r.value["floorplan.displayUnit"]).toBe("ft");
    const u = await updateSetting("floorplan.displayUnit", "mm");
    expect(u.ok && u.value["floorplan.displayUnit"]).toBe("mm");
  });

  it("returns a VALIDATION error for a bad value", async () => {
    // @ts-expect-error deliberately invalid
    const u = await updateSetting("floorplan.displayUnit", "yd");
    expect(!u.ok && u.error.code).toBe("VALIDATION");
  });

  it("saves and clears the key without ever exposing it", async () => {
    expect((await loadSecretsStatus())).toMatchObject({ ok: true, value: { geminiConfigured: false } });
    const saved = await saveGeminiKey("AIza-secret");
    expect(JSON.stringify(saved)).not.toContain("AIza");
    expect(saved).toMatchObject({ ok: true, value: { geminiConfigured: true, source: "keyring" } });
    expect(await clearGeminiKey()).toMatchObject({ ok: true, value: { geminiConfigured: false } });
  });

  it("rejects a blank key locally", async () => {
    const r = await saveGeminiKey("   ");
    expect(!r.ok && r.error.code).toBe("VALIDATION");
  });
});
