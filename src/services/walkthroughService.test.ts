import { describe, expect, it, vi } from "vitest";
import { AppError } from "../domain/shared/errors";
import { err, ok } from "../domain/shared/result";
import { createDefaultScene } from "../domain/floorplan/defaultScene";
import { roomStateFromScene, type RoomState } from "../domain/room/roomState";
import { dryRunWalkthrough, generateWalkthrough, type FrameCache, type ImageProvider } from "./walkthroughService";

function state(): RoomState {
  const doc = createDefaultScene();
  doc.furniture = [{ id: "bed-1", roomId: 0, kind: "bed", source: "geometry", roomLabel: "Bedroom", x: 10, y: 6, width: 5.2, depth: 6.8, height: 2.4, rotation: 0, confidence: 1 }];
  return roomStateFromScene(doc, 0);
}

const png = new Uint8Array([1, 2, 3]);
const renderReference = async () => png;

function provider(): ImageProvider & { generate: ReturnType<typeof vi.fn> } {
  return { id: "hf", model: "m", estimatedCostUsd: 0.1, generate: vi.fn(async () => ok(new Uint8Array([9]))) };
}

function memoryCache(): FrameCache & { size: () => number } {
  const m = new Map<string, Uint8Array>();
  return { get: async (k) => m.get(k) ?? null, set: async (k, v) => void m.set(k, v), size: () => m.size };
}

describe("dryRunWalkthrough", () => {
  it("passes for a furnished room and makes no image calls", async () => {
    const p = provider();
    const r = await dryRunWalkthrough(state(), { style: "modern", provider: p, renderReference });
    expect(r.ok).toBe(true);
    expect(r.stops).toHaveLength(4);
    expect(r.estimatedCostUsd).toBeCloseTo(0.4);
    expect(p.generate).not.toHaveBeenCalled();
  });

  it("fails without furniture or when the reference cannot render", async () => {
    const s = { ...state(), items: [] };
    expect((await dryRunWalkthrough(s, { style: "", provider: provider(), renderReference })).issues[0]).toMatch(/no furniture/);
    const bad = await dryRunWalkthrough(state(), { style: "", provider: provider(), renderReference: async () => { throw new Error("boom"); } });
    expect(bad.ok).toBe(false);
    expect(bad.issues.join(" ")).toContain("boom");
  });
});

describe("generateWalkthrough", () => {
  it("refuses to start when validation fails", async () => {
    const p = provider();
    const res = await generateWalkthrough({ ...state(), items: [] }, { style: "", provider: p, renderReference });
    expect(res.ok).toBe(false);
    expect(p.generate).not.toHaveBeenCalled();
  });

  it("stops at max_spend_usd and resumes from the cache", async () => {
    const p = provider();
    const cache = memoryCache();
    const first = await generateWalkthrough(state(), { style: "x", provider: p, cache, renderReference, maxSpendUsd: 0.25 });
    expect(first.ok && first.value.frames).toHaveLength(2);
    expect(first.ok && first.value.stoppedForBudget).toBe(true);
    expect(p.generate).toHaveBeenCalledTimes(2);

    const second = await generateWalkthrough(state(), { style: "x", provider: p, cache, renderReference, maxSpendUsd: 0.25 });
    expect(second.ok && second.value.frames.map((f) => f.cached)).toEqual([true, true, false, false]);
    expect(p.generate).toHaveBeenCalledTimes(4);
    expect(second.ok && second.value.stoppedForBudget).toBe(false);
  });

  it("changes the cache key when the style changes", async () => {
    const p = provider();
    const cache = memoryCache();
    await generateWalkthrough(state(), { style: "a", provider: p, cache, renderReference });
    await generateWalkthrough(state(), { style: "b", provider: p, cache, renderReference });
    expect(cache.size()).toBe(8);
  });

  it("passes the layout reference and the previous frame to the provider", async () => {
    const p = provider();
    await generateWalkthrough(state(), { style: "", provider: p, renderReference });
    expect(p.generate.mock.calls[0]![0].references).toHaveLength(1);
    expect(p.generate.mock.calls[1]![0].references).toHaveLength(2);
  });

  it("returns partial frames on a provider failure and propagates cancel", async () => {
    const p = provider();
    p.generate.mockResolvedValueOnce(ok(new Uint8Array([1]))).mockResolvedValueOnce(err(new AppError("UPSTREAM_ERROR", "bad")));
    const res = await generateWalkthrough(state(), { style: "", provider: p, renderReference });
    expect(res.ok && res.value.frames).toHaveLength(1);
    expect(res.ok && res.value.failed?.stop).toBe("center_pan");

    p.generate.mockResolvedValueOnce(err(new AppError("CANCELLED", "no")));
    const cancelled = await generateWalkthrough(state(), { style: "", provider: p, renderReference });
    expect(cancelled.ok).toBe(false);
  });

  it("waits out a short rate limit and retries, but not a long one", async () => {
    const limited = (s: number) => err<Uint8Array>(new AppError("RATE_LIMITED", "slow down", { retryAfterSeconds: s }));
    const p = provider();
    p.generate.mockResolvedValueOnce(limited(12));
    const waits: number[] = [];
    const status: string[] = [];
    const res = await generateWalkthrough(state(), { style: "", provider: p, renderReference, sleep: async (ms) => void waits.push(ms), onStatus: (m) => status.push(m) });
    expect(res.ok && res.value.frames).toHaveLength(4);
    expect(waits).toEqual([13000]);
    expect(status[0]).toContain("Rate limited");

    const q = provider();
    q.generate.mockResolvedValue(limited(300));
    const long = await generateWalkthrough(state(), { style: "", provider: q, renderReference, sleep: async () => undefined });
    expect(long.ok && long.value.failed?.error.code).toBe("RATE_LIMITED");
    expect(q.generate).toHaveBeenCalledTimes(1);
  });

  it("generates only the requested view, with an earlier frame as the second reference", async () => {
    const p = provider();
    const earlier = new Uint8Array([7, 7]);
    const res = await generateWalkthrough(state(), { style: "", provider: p, renderReference, only: "center_pan", previousFrame: earlier });
    expect(res.ok && res.value.frames.map((f) => f.stop)).toEqual(["center_pan"]);
    expect(p.generate).toHaveBeenCalledTimes(1);
    expect(p.generate.mock.calls[0]![0].references).toEqual([png, earlier]);
  });

  it("reuses a cached view, and refresh makes a new one", async () => {
    const p = provider();
    const cache = memoryCache();
    await generateWalkthrough(state(), { style: "x", provider: p, cache, renderReference, only: "entrance" });
    const again = await generateWalkthrough(state(), { style: "x", provider: p, cache, renderReference, only: "entrance" });
    expect(again.ok && again.value.frames[0]!.cached).toBe(true);
    expect(p.generate).toHaveBeenCalledTimes(1);
    const fresh = await generateWalkthrough(state(), { style: "x", provider: p, cache, renderReference, only: "entrance", refresh: true });
    expect(fresh.ok && fresh.value.frames[0]!.cached).toBe(false);
    expect(p.generate).toHaveBeenCalledTimes(2);
  });

  it("does not reuse a cached image when the room changes", async () => {
    const p = provider();
    const cache = memoryCache();
    await generateWalkthrough(state(), { style: "x", provider: p, cache, renderReference, only: "entrance" });
    const moved = state();
    moved.items[0]!.x = 12;
    await generateWalkthrough(moved, { style: "x", provider: p, cache, renderReference, only: "entrance" });
    expect(p.generate).toHaveBeenCalledTimes(2);
  });

  it("dry-runs one view: one image to estimate", async () => {
    const r = await dryRunWalkthrough(state(), { style: "", provider: provider(), renderReference, only: "window_angle" });
    expect(r.stops.map((x) => x.id)).toEqual(["window_angle"]);
    expect(r.estimatedCostUsd).toBeCloseTo(0.1);
  });
});
