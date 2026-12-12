import { beforeEach, describe, expect, it } from "vitest";
import { resetFakes } from "../infra/ipc/fake";
import { createMemoryFrameCache } from "../infra/files/walkthroughCache";
import { createDefaultScene } from "../domain/floorplan/defaultScene";
import { roomStateFromScene } from "../domain/room/roomState";
import { renderLayoutSvg } from "../domain/room/layoutReference";
import { clearHfToken, createHfImageProvider, saveHfToken } from "./hfImageProvider";
import { generateWalkthrough } from "./walkthroughService";

function state() {
  const doc = createDefaultScene();
  doc.furniture = [{ id: "bed-1", roomId: 0, kind: "bed", source: "geometry", roomLabel: "Bedroom", x: 10, y: 6, width: 5.2, depth: 6.8, height: 2.4, rotation: 0, confidence: 1 }];
  return roomStateFromScene(doc, 0);
}
const renderReference = async (s: ReturnType<typeof state>) => new TextEncoder().encode(renderLayoutSvg(s));

describe("hf image provider (fake IPC)", () => {
  beforeEach(() => resetFakes());

  it("fails with NOT_CONFIGURED until a token is saved", async () => {
    const p = createHfImageProvider();
    const r = await p.generate({ prompt: "a room", references: [] });
    expect(!r.ok && r.error.code).toBe("NOT_CONFIGURED");
  });

  it("rejects malformed tokens and returns decoded bytes once configured", async () => {
    expect((await saveHfToken("nope")).ok).toBe(false);
    expect((await saveHfToken("hf_abc")).ok).toBe(true);
    const r = await createHfImageProvider().generate({ prompt: "a room", references: [] });
    expect(r.ok && r.value.length).toBeGreaterThan(8);
    expect(r.ok && Array.from(r.value.slice(1, 4))).toEqual([0x50, 0x4e, 0x47]);
    await clearHfToken();
    expect((await createHfImageProvider().generate({ prompt: "x", references: [] })).ok).toBe(false);
  });

  it("returns CANCELLED for an already-aborted signal", async () => {
    const c = new AbortController();
    c.abort();
    const r = await createHfImageProvider().generate({ prompt: "x", references: [], signal: c.signal });
    expect(!r.ok && r.error.code).toBe("CANCELLED");
  });

  it("runs a full walkthrough without references and without mentioning one in the prompt", async () => {
    await saveHfToken("hf_abc");
    const res = await generateWalkthrough(state(), { style: "modern", provider: createHfImageProvider(), cache: createMemoryFrameCache(), renderReference, maxSpendUsd: 1 });
    expect(res.ok && res.value.frames).toHaveLength(4);
    expect(res.ok && res.value.frames[0]!.prompt).not.toContain("attached");
    expect(res.ok && res.value.spentUsd).toBe(0);
  });
});
