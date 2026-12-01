import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiGenerateRequest } from "../domain/ai/ai.schema";
import { ARCHLANG_EXAMPLE } from "../domain/archlang/prompts";
import * as compiler from "../infra/archlang/compiler";
import { resetFakes } from "../infra/ipc/fake";
import { setFakeAiBehavior } from "../infra/ipc/fakeAi";
import { generateFloorPlanFromArchlang, generateFloorPlanHybrid } from "./archlangGenerationService";

afterEach(() => vi.restoreAllMocks());
beforeEach(() => resetFakes());

const reply = (source: string) => `Here is the plan:\n\`\`\`arch\n${source}\n\`\`\``;

function script(replies: string[], seen: AiGenerateRequest[] = []) {
  setFakeAiBehavior((request) => {
    seen.push(request);
    return { text: replies.shift() ?? "", provider: "ollama", model: "fake" };
  });
  return seen;
}

const BROKEN = ARCHLANG_EXAMPLE.replace("window on living.left width 1500", "window on living.left width 99999");
// Hall has no path to the rest: remove the open wall between living and hall.
const UNREACHABLE = ARCHLANG_EXAMPLE.replace(" open between living and hall", "");

describe("generateFloorPlanFromArchlang", () => {
  it("compiles the model's source and converts it to walls, openings and rooms", async () => {
    const seen = script([reply(ARCHLANG_EXAMPLE)]);
    const result = await generateFloorPlanFromArchlang("a one bedroom flat");
    if (!result.ok) throw result.error;
    const plan = result.value;
    expect(seen).toHaveLength(1);
    expect(seen[0].prompt).toContain("Request: a one bedroom flat");
    expect(plan.rooms.map((r) => r.id).sort()).toEqual(["bath", "bed", "hall", "kitchen", "living"]);
    expect(plan.walls.length).toBeGreaterThan(5);
    expect(plan.openings.some((o) => o.type === "window")).toBe(true);
    expect(plan.openings.some((o) => o.type === "door")).toBe(true);
    expect(plan.openings.every((o) => plan.walls.some((w) => w.id === o.wallId))).toBe(true);
    expect(plan.source).toContain('plan "Flat"');
  });

  it("feeds compile errors back to the model and uses the corrected source", async () => {
    const seen = script([reply(BROKEN), reply(ARCHLANG_EXAMPLE)]);
    const result = await generateFloorPlanFromArchlang("a flat");
    if (!result.ok) throw result.error;
    expect(seen).toHaveLength(2);
    expect(seen[1].prompt).toContain("compiler errors");
    expect(seen[1].prompt).toContain("line ");
    expect(result.value.warnings.some((w) => /unreachable|reached/i.test(w))).toBe(false);
  });

  it("asks for a fix when a room is unreachable, and keeps the better result", async () => {
    const seen = script([reply(UNREACHABLE), reply(ARCHLANG_EXAMPLE)]);
    const result = await generateFloorPlanFromArchlang("a flat");
    if (!result.ok) throw result.error;
    expect(seen).toHaveLength(2);
    expect(seen[1].prompt).toContain("compiler warnings");
    expect(seen[1].prompt).toMatch(/reached from the entrance/);
  });

  it("returns the best candidate even if layout issues remain after all attempts", async () => {
    script([reply(UNREACHABLE), reply(UNREACHABLE), reply(UNREACHABLE), reply(UNREACHABLE)]);
    const result = await generateFloorPlanFromArchlang("a flat");
    if (!result.ok) throw result.error;
    expect(result.value.warnings.some((w) => /reached from the entrance/.test(w))).toBe(true);
  });

  it("gates on the brief: wrong bedroom count is sent back for correction", async () => {
    const seen = script([reply(ARCHLANG_EXAMPLE), reply(ARCHLANG_EXAMPLE)]);
    const result = await generateFloorPlanFromArchlang("a 2 bedroom flat");
    if (!result.ok) throw result.error;
    expect(seen.length).toBeGreaterThanOrEqual(2); // kept asking while the gate failed
    expect(seen[1].prompt).toContain("2 bedroom");
    expect(result.value.warnings.some((w) => w.includes("2 bedroom"))).toBe(true);
  });

  it("fails clearly when the model never produces compilable source", async () => {
    script(["no code here", "still nothing", "nope", "nada", "no", "nothing"]);
    const result = await generateFloorPlanFromArchlang("a flat");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain("after 6 attempts");
  });

  it("rejects an empty brief without calling the model", async () => {
    const seen = script([]);
    const result = await generateFloorPlanFromArchlang("   ");
    expect(result.ok).toBe(false);
    expect(seen).toHaveLength(0);
  });

  it("honours cancellation", async () => {
    script([reply(ARCHLANG_EXAMPLE)]);
    const controller = new AbortController();
    controller.abort();
    const result = await generateFloorPlanFromArchlang("a flat", { signal: controller.signal });
    expect(!result.ok && result.error.code).toBe("CANCELLED");
  });

  it("reports a compiler that cannot load as an error, not a crash, and does not keep asking the model", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(compiler, "compileArch").mockRejectedValueOnce(new Error("Failed to fetch dynamically imported module"));
    const seen = script([reply(ARCHLANG_EXAMPLE), reply(ARCHLANG_EXAMPLE)]);
    const result = await generateFloorPlanFromArchlang("a flat");
    expect(!result.ok && result.error.code).toBe("IO");
    expect(!result.ok && result.error.message).toContain("could not run");
    expect(seen).toHaveLength(1);
  });
});

describe("generateFloorPlanHybrid", () => {
  const program = {
    grid_unit_m: 0.5,
    entrance_room: "hall",
    rooms: [
      { id: "hall", type: "hallway", area_m2: 8, zone: "core" },
      { id: "living", type: "living_room", area_m2: 25, zone: "front" },
      { id: "kitchen", type: "kitchen", area_m2: 12, zone: "service" },
      { id: "bed1", type: "bedroom", area_m2: 14, zone: "private" },
      { id: "bath", type: "bathroom", area_m2: 6, zone: "service" },
    ],
  };
  const links = {
    links: [
      { from: "hall", to: "living", connection: "open" },
      { from: "living", to: "kitchen", connection: "open" },
      { from: "hall", to: "bed1", connection: "door" },
      { from: "hall", to: "bath", connection: "door" },
    ],
  };
  const jsonScript = (outputs: unknown[], seen: AiGenerateRequest[] = []) => {
    setFakeAiBehavior((request) => {
      seen.push(request);
      const next = outputs.shift();
      return { text: next === undefined ? "" : JSON.stringify(next), provider: "ollama", model: "fake" };
    });
    return seen;
  };

  it("solves the layout with the two JSON passes, then draws it through the ArchLang compiler", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const seen = jsonScript([program, links]);
    const result = await generateFloorPlanHybrid("a small flat");
    if (!result.ok) throw result.error;
    expect(seen).toHaveLength(2); // no model call writes ArchLang
    expect(result.value.source).toContain('plan "Generated plan"');
    expect(result.value.source).toContain("walls from rooms");
    expect(result.value.walls.every((w) => w.id.startsWith("arch-"))).toBe(true);
    expect(result.value.openings.some((o) => o.type === "window")).toBe(true);
    expect(result.value.openings.some((o) => o.type === "door")).toBe(true);
    expect(result.value.rooms.map((r) => r.id).sort()).toEqual(["bath", "bed1", "hall", "kitchen", "living"]);
    expect(result.value.warnings.some((w) => w.includes("ArchLang drawing skipped"))).toBe(false);
  });

  it("falls back to the solver's own plan, with a reason, if the compiler rejects the source", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(compiler, "compileArch").mockResolvedValueOnce({ ok: false, errors: [{ message: "rooms overlap" }] });
    jsonScript([program, links]);
    const result = await generateFloorPlanHybrid("a small flat");
    if (!result.ok) throw result.error;
    expect(result.value.source).toBe("");
    expect(result.value.warnings[0]).toContain("ArchLang drawing skipped: the compiler rejected the generated source: rooms overlap");
    expect(result.value.walls.some((w) => !w.id.startsWith("arch-"))).toBe(true);
  });

  it("falls back, not fails, when the compiler cannot load", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(compiler, "compileArch").mockRejectedValueOnce(new Error("module missing"));
    jsonScript([program, links]);
    const result = await generateFloorPlanHybrid("a small flat");
    if (!result.ok) throw result.error;
    expect(result.value.warnings[0]).toContain("the compiler could not run (module missing)");
  });

  it("passes model and brief errors through unchanged", async () => {
    const result = await generateFloorPlanHybrid("   ");
    expect(!result.ok && result.error.message).toBe("Describe the rooms and dimensions you want first.");
  });
});
