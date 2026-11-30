import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "../domain/shared/errors";
import { createDefaultScene } from "../domain/floorplan/defaultScene";
import type { Opening, Wall } from "../domain/floorplan/types";
import { resetFakes } from "../infra/ipc/fake";
import { setFakeAiBehavior, setFakeAiStatus } from "../infra/ipc/fakeAi";
import { furnish } from "./furnitureService";

const wall = (id: string, x1: number, y1: number, x2: number, y2: number, height = 8): Wall => ({ id, x1, y1, x2, y2, thickness: 0.5, height });
// Bedroom 0..14 and living 14..28, 16 ft deep so catalog-sized pieces fit.
const plan = (height = 8) => ({
  walls: [wall("t", 0, 0, 28, 0, height), wall("b", 28, 16, 0, 16, height), wall("l", 0, 16, 0, 0, height), wall("r", 28, 0, 28, 16, height), wall("m", 14, 0, 14, 16, height)],
  openings: [{ id: "d", wallId: "m", type: "door", positionOnWall: 0.5, width: 3 }] as Opening[],
});

const online = (provider: "ollama" | "gemini" = "ollama") =>
  setFakeAiStatus({ provider, online: true, models: provider === "gemini" ? ["gemini-x", "gemini-fast"] : ["llama3.2"], baseUrl: null });
const reply = (text: string, provider: "ollama" | "gemini" = "ollama", model = "llama3.2") => () => ({ text, provider, model });
const counter = () => {
  let n = 0;
  return () => `id-${++n}`;
};
const rows = '{"furniture":[[0,"bed",6,8,0],[1,"sofa",21,8,0]]}';

beforeEach(() => resetFakes());

async function run(scene = plan(), options = {}) {
  const r = await furnish(scene, { ids: counter(), ...options });
  if (!r.ok) throw r.error;
  return r.value;
}

describe("AI unavailable", () => {
  it("uses the geometry plan with the Ollama-offline note", async () => {
    const scene = createDefaultScene();
    const r = await run(scene);
    expect(r.mode).toBe("geometry");
    expect(r.note).toBe("Ollama is offline; used the local geometry-based room guess.");
    expect(r.plan.furniture.length).toBeGreaterThan(0);
    expect(r.plan.furniture.every((f) => f.source === "geometry")).toBe(true);
  });

  it("explains a missing Gemini key", async () => {
    setFakeAiStatus({ provider: "gemini", online: false, models: ["gemini-x"], missingKeys: ["GEMINI_API_KEY"] });
    expect((await run()).note).toBe("Gemini is not configured; used the local geometry-based room guess.");
  });

  it("treats a provider with no models as unavailable", async () => {
    setFakeAiStatus({ provider: "ollama", online: true, models: [] });
    expect((await run()).mode).toBe("geometry");
  });
});

describe("AI success", () => {
  it("validates and returns the model's placements with the documented note", async () => {
    online();
    setFakeAiBehavior(reply(rows));
    const r = await run();
    expect(r.mode).toBe("local-llm");
    expect(r.model).toBe("llama3.2");
    expect(r.note).toBe(`Ollama llama3.2 suggested ${r.plan.furniture.length} placements; room, wall, and door clearances were checked locally.`);
    expect(r.plan.furniture.find((f) => f.kind === "bed")).toMatchObject({ source: "local-llm", x: 6, y: 8 });
    expect(r.plan.rooms).toHaveLength(2);
  });

  it("labels Gemini results", async () => {
    online("gemini");
    setFakeAiBehavior(reply(rows, "gemini", "gemini-x"));
    const r = await run();
    expect(r.mode).toBe("gemini");
    expect(r.note.startsWith("Gemini gemini-x suggested ")).toBe(true);
    expect(r.plan.furniture.find((f) => f.kind === "bed")?.source).toBe("gemini");
  });

  it("rescales furniture to the walls' median height (clamped to 1.5×)", async () => {
    online();
    setFakeAiBehavior(reply(rows));
    const r = await run(plan(16));
    expect(r.plan.furniture.find((f) => f.kind === "bed")?.width).toBeCloseTo(5.2 * 1.5);
  });

  it("recovers complete rows from truncated output", async () => {
    online();
    setFakeAiBehavior(reply('{"furniture":[[0,"bed",6,8,0],[1,"sofa",21,8,0],[1,"coff'));
    const r = await run();
    expect(r.mode).toBe("local-llm");
    expect(r.plan.furniture.some((f) => f.kind === "bed" && f.source === "local-llm")).toBe(true);
  });

  it("sends the log label separately from the prompt and asks for JSON", async () => {
    online();
    let seen: Record<string, unknown> = {};
    setFakeAiBehavior((req) => {
      seen = { ...req };
      return { text: rows, provider: "ollama", model: "llama3.2" };
    });
    await run();
    expect(seen.operation).toBe("furniture-layout");
    expect(String(seen.prompt)).not.toContain("furniture-layout");
    expect(String(seen.prompt)).toContain("Room 0 (bedroom)");
    expect(seen.responseJsonSchema).toEqual({});
  });

  it("passes a chosen model through", async () => {
    online();
    let model: unknown;
    setFakeAiBehavior((req) => {
      model = req.model;
      return { text: rows, provider: "ollama", model: "qwen2.5" };
    });
    const r = await run(plan(), { model: " qwen2.5 " });
    expect(model).toBe("qwen2.5");
    expect(r.model).toBe("qwen2.5");
  });
});

describe("fallbacks never throw to the UI", () => {
  it("falls back when the response is not usable JSON", async () => {
    online();
    setFakeAiBehavior(reply("I cannot help with that"));
    const r = await run();
    expect(r.mode).toBe("geometry");
    expect(r.note).toBe(
      "Ollama could not return a safe layout; used the local geometry-based guess (The AI returned a response that did not match the expected format.).",
    );
    expect(r.plan.furniture.length).toBeGreaterThan(0);
  });

  it("falls back with the provider error message", async () => {
    online("gemini");
    setFakeAiBehavior(() => {
      throw new AppError("RATE_LIMITED", "Gemini rate limit reached. Wait a moment before trying again.");
    });
    const r = await run();
    expect(r.mode).toBe("geometry");
    expect(r.note).toContain("Gemini could not return a safe layout");
    expect(r.note).toContain("Gemini rate limit reached. Wait a moment before trying again.");
  });

  it("repairs an unsafe position by snapping to the planner's spot for that kind (still an AI result)", async () => {
    online();
    setFakeAiBehavior(reply('{"furniture":[[0,"bed",500,500,0]]}'));
    const r = await run();
    expect(r.mode).toBe("local-llm");
    expect(r.plan.furniture.find((f) => f.kind === "bed")).toMatchObject({ source: "local-llm" });
    expect(r.plan.furniture.find((f) => f.kind === "bed")!.x).toBeLessThan(14);
  });

  it("falls back when every suggestion is unsafe and unrepairable", async () => {
    online();
    // The geometry planner never places a desk or chair in these rooms, so there is nothing to snap to.
    setFakeAiBehavior(reply('{"furniture":[[0,"desk",500,500,0],[1,"chair",-40,2,0]]}'));
    const r = await run();
    expect(r.mode).toBe("geometry");
    expect(r.note).toContain("did not fit safely inside the detected rooms");
  });

  it("falls back when the plan has no enclosed rooms", async () => {
    online();
    setFakeAiBehavior(reply(rows));
    const open = { walls: [wall("a", 0, 0, 10, 0), wall("b", 10, 0, 10, 10)], openings: [] };
    const r = await run(open);
    expect(r.mode).toBe("geometry");
    expect(r.note).toContain("does not contain any enclosed rooms to furnish");
    expect(r.plan.furniture).toEqual([]);
  });

  it("handles an empty plan without throwing", async () => {
    online();
    const r = await run({ walls: [], openings: [] });
    expect(r.mode).toBe("geometry");
    expect(r.plan.furniture).toEqual([]);
  });
});

describe("cancellation", () => {
  it("returns CANCELLED (and no fallback plan) when the user cancels", async () => {
    online();
    setFakeAiBehavior(() => new Promise(() => undefined));
    const controller = new AbortController();
    const pending = furnish(plan(), { ids: counter(), signal: controller.signal });
    await Promise.resolve();
    await Promise.resolve();
    controller.abort();
    const r = await pending;
    expect(!r.ok && r.error.code).toBe("CANCELLED");
  });

  it("does not call the model when already cancelled", async () => {
    online();
    let called = false;
    setFakeAiBehavior(() => {
      called = true;
      return { text: rows, provider: "ollama", model: "m" };
    });
    const controller = new AbortController();
    controller.abort();
    const r = await furnish(plan(), { ids: counter(), signal: controller.signal });
    expect(!r.ok && r.error.code).toBe("CANCELLED");
    expect(called).toBe(false);
  });
});
