import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiGenerateRequest } from "../domain/ai/ai.schema";
import { AppError } from "../domain/shared/errors";
import type { GeneratedFloorPlan } from "../domain/layout/generatedPlan";
import type { Result } from "../domain/shared/result";
import { resetFakes } from "../infra/ipc/fake";
import { setFakeAiBehavior } from "../infra/ipc/fakeAi";
import { generateFloorPlanFromPrompt, parsePastedPlan, parseSemanticPlan } from "./floorPlanGenerationService";

const parseGeneratedFloorPlan = (text: string) => parseOrThrow(parseSemanticPlan, text);
const parsePastedFloorPlan = (text: string) => parseOrThrow(parsePastedPlan, text);

afterEach(() => {
  vi.restoreAllMocks();
});

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

const roomProgram = {
  grid_unit_m: 0.5,
  entrance_room: "living",
  rooms: [
    { id: "living", type: "living_room", area_m2: 25, zone: "front" },
    { id: "bed_1", type: "study", area_m2: 25, zone: "front" },
    { id: "kitchen", type: "kitchen", area_m2: 25, zone: "front" },
  ],
};

const linksResponse = {
  links: [
    { from: "living", to: "bed_1", connection: "door" },
    { from: "bed_1", to: "kitchen", connection: "open" },
  ],
};

/** Windows are derived from room function and size (25 m² rooms get two). */
const derivedWindows = [2, 2, 2];

const semanticPlan = {
  ...roomProgram,
  rooms: roomProgram.rooms.map((room, index) => ({
    ...room,
    windows: derivedWindows[index],
  })),
  links: linksResponse.links,
};

type Request = AiGenerateRequest;

/** Scripted fake AI: each request consumes the next output (a value, serialised as JSON). */
function stubPasses(outputs: unknown[], requests: Request[] = []) {
  setFakeAiBehavior((req) => {
    requests.push(req);
    const next = outputs.shift();
    return { text: next === undefined ? "" : JSON.stringify(next), provider: "ollama", model: "fake" };
  });
  return requests;
}

/** Unwraps the service's Result so the legacy assertions (return a plan / throw on failure) still read the same. */
async function generate(brief: string, options: Parameters<typeof generateFloorPlanFromPrompt>[1] = {}): Promise<GeneratedFloorPlan> {
  const r = await generateFloorPlanFromPrompt(brief, options);
  if (!r.ok) throw r.error;
  return r.value;
}

type JsonSchema = { properties: Record<string, { items: { required: string[] } }> };
const schema = (req: Request) => req.responseJsonSchema as unknown as JsonSchema;

function parseOrThrow(parse: (text: string) => Result<GeneratedFloorPlan>, text: string) {
  const r = parse(text);
  if (!r.ok) throw r.error;
  return r.value;
}

describe("iterative semantic AI floor-plan generation", () => {
  it("runs two strict passes, derives windows, and adapts the merged plan", async () => {
    const requests = stubPasses([roomProgram, linksResponse]);
    const plan = await generate(
      "25 m² living room and two connected rooms",
      { model: "qwen2.5" },
    );

    expect(plan.name).toBe("AI Generated Floor Plan");
    expect(plan.rooms).toHaveLength(3);
    expect(plan.walls.length).toBeGreaterThan(0);
    expect(plan.openings.filter((opening) => opening.type === "door")).toHaveLength(3);
    expect(plan.openings.every((opening) =>
      plan.walls.some((wall) => wall.id === opening.wallId),
    )).toBe(true);
    expect(plan.warnings).toEqual([]);
    expect(requests).toHaveLength(2);
    expect(plan.openings.filter((opening) => opening.type === "window").length).toBeGreaterThan(0);

    const bodies = requests;
    expect(bodies[0].prompt).toContain("Pass 1/2");
    expect(Object.keys(schema(bodies[0]).properties)).toEqual([
      "grid_unit_m",
      "entrance_room",
      "rooms",
    ]);
    expect(schema(bodies[0]).properties.rooms.items.required).toEqual([
      "id",
      "type",
      "area_m2",
      "zone",
    ]);

    expect(bodies[1].prompt).toContain("Pass 2/2");
    expect(bodies[1].prompt).toContain('"id":"living"');
    expect(Object.keys(schema(bodies[1]).properties)).toEqual(["links"]);

    expect(bodies.every((body) => body.temperature === 0.1)).toBe(true);
  });

  it("rejects an invalid room program before requesting links", async () => {
    const invalidProgram = {
      ...roomProgram,
      entrance_room: "missing",
    };
    const requests = stubPasses(Array(5).fill(invalidProgram));

    await expect(generate("A connected home")).rejects.toThrow(
      "Stopped after 5 failed attempts for pass-1-room-program",
    );
    expect(requests).toHaveLength(5);
    expect(requests[1].prompt).toContain(
      'entrance_room "missing" does not exist',
    );
    expect(requests[1].prompt).toContain(
      "Fix the existing output",
    );
  });

  it("rejects a disconnected link graph before solving", async () => {
    const requests = stubPasses([roomProgram, ...Array(5).fill({ links: [] })]);

    await expect(generate("A connected home")).rejects.toThrow(
      "Stopped after 5 failed attempts for pass-2-circulation",
    );
    expect(requests).toHaveLength(6);
    expect(requests[2].prompt).toContain(
      "room-link graph is disconnected",
    );
  });

  it("names the exact unknown room id in circulation errors", async () => {
    const badLinks = {
      links: [{ from: "living", to: "garden", connection: "door" }],
    };
    const requests = stubPasses([roomProgram, ...Array(5).fill(badLinks)]);

    await expect(generate("A connected home")).rejects.toThrow(
      "link 1 (living -> garden) references unknown room id(s): garden",
    );
    expect(requests[2].prompt).toContain(
      "unknown room id(s): garden",
    );
  });

  it("drops duplicate circulation links instead of retrying", async () => {
    const duplicateLinks = {
      links: [
        ...linksResponse.links,
        { from: "bed_1", to: "living", connection: "door" },
      ],
    };
    const requests = stubPasses([roomProgram, duplicateLinks]);

    const plan = await generate("A connected home");

    expect(requests).toHaveLength(2);
    expect(plan.openings.filter((opening) => opening.type === "door")).toHaveLength(
      linksResponse.links.length + 1,
    );
    expect(plan.warnings).toEqual([]);
  });

  it("rejects circulation that forces a walk through a bedroom, with a fixable error", async () => {
    const program = {
      grid_unit_m: 0.5,
      entrance_room: "living",
      rooms: [
        { id: "living", type: "living_room", area_m2: 20, zone: "front" },
        { id: "bed_a", type: "bedroom", area_m2: 12, zone: "private" },
        { id: "bath", type: "bathroom", area_m2: 5, zone: "service" },
      ],
    };
    const chained = {
      links: [
        { from: "living", to: "bed_a", connection: "door" },
        { from: "bed_a", to: "bath", connection: "door" },
      ],
    };
    const requests = stubPasses([program, ...Array(5).fill(chained)]);

    await expect(generate("A flat")).rejects.toThrow("Stopped after 5 failed attempts for pass-2-circulation");
    expect(requests[2].prompt).toContain("through a bedroom");
  });

  it("gates the room program on counts and total area stated in the brief", async () => {
    const requests = stubPasses([roomProgram, ...Array(4).fill(roomProgram)]);

    await expect(generate("A 2 bedroom flat")).rejects.toThrow("Stopped after 5 failed attempts for pass-1-room-program");
    expect(requests[1].prompt).toContain("does not match the brief");
    expect(requests[1].prompt).toContain('exactly 2 room(s) with type "bedroom"');
  });

  it("asks whether to continue after five failures and resumes another retry batch", async () => {
    const continueRetry = vi.fn(async () => true);
    const requests = stubPasses([
      roomProgram,
      ...Array(5).fill({ links: [] }),
      linksResponse,
    ]);

    const plan = await generate("A connected home", {
      onRetryLimit: continueRetry,
    });

    expect(plan.rooms).toHaveLength(3);
    expect(requests).toHaveLength(7);
    expect(continueRetry).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: "pass-2-circulation",
        attempts: 5,
        batch: 1,
      }),
    );
  });

  it("applies a valid minimal repair patch and re-solves the plan", async () => {
    const tinyProgram = {
      grid_unit_m: 0.5,
      entrance_room: "tiny",
      rooms: [{ id: "tiny", type: "living_room", area_m2: 0.1, zone: "front" }],
    };
    const repairPatch = {
      room_updates: [{ id: "tiny", zone: null, area_m2: 1 }],
      link_updates: [],
      link_removals: [],
    };
    const requests = stubPasses([
      tinyProgram,
      { links: [] },
      repairPatch,
    ]);

    const plan = await generate("A tiny room");

    expect(requests).toHaveLength(3);
    expect(requests[2].prompt).toContain("area-drift");
    expect(plan.rooms[0].area_m2).toBe(1);
    expect(plan.warnings).toEqual([]);
  });

  it("caps geometry repair at two iterations", async () => {
    const tinyProgram = {
      grid_unit_m: 0.5,
      entrance_room: "tiny",
      rooms: [{ id: "tiny", type: "living_room", area_m2: 0.1, zone: "front" }],
    };
    const driftingPatch = (area_m2: number) => ({
      room_updates: [{ id: "tiny", zone: null, area_m2 }],
      link_updates: [],
      link_removals: [],
    });
    const requests = stubPasses([
      tinyProgram,
      { links: [] },
      driftingPatch(0.2),
      driftingPatch(0.3),
    ]);

    const plan = await generate("A tiny room");

    expect(requests).toHaveLength(4);
    expect(plan.warnings.some((warning) => warning.includes("differs from target area"))).toBe(
      true,
    );
  });

  it("stops repairing when the model returns an unchanged patch", async () => {
    const tinyProgram = {
      grid_unit_m: 0.5,
      entrance_room: "tiny",
      rooms: [{ id: "tiny", type: "living_room", area_m2: 0.1, zone: "front" }],
    };
    const noOpPatch = {
      room_updates: [],
      link_updates: [],
      link_removals: [],
    };
    const requests = stubPasses([
      tinyProgram,
      { links: [] },
      noOpPatch,
    ]);

    const plan = await generate("A tiny room");

    expect(requests).toHaveLength(3);
    expect(
      plan.warnings.some((warning) => warning.includes("returned no changes")),
    ).toBe(true);
  });

  it("keeps a disconnecting link removal instead of discarding the repair patch", async () => {
    const program = {
      grid_unit_m: 0.5,
      entrance_room: "living",
      rooms: [
        { id: "living", type: "living_room", area_m2: 0.25, zone: "front" },
        { id: "bed", type: "bedroom", area_m2: 25, zone: "private" },
      ],
    };
    const links = {
      links: [{ from: "living", to: "bed", connection: "door" }],
    };
    const repairPatch = {
      room_updates: [{ id: "living", zone: null, area_m2: 3 }],
      link_updates: [],
      link_removals: [{ from: "living", to: "bed" }],
    };
    const requests = stubPasses([program, links, repairPatch]);

    const plan = await generate("A tiny living room with a bedroom");

    expect(requests).toHaveLength(3);
    expect(plan.rooms.find((room) => room.id === "living")?.area_m2).toBe(3);
    expect(
      plan.warnings.some((warning) => warning.includes("kept the link between")),
    ).toBe(true);
  });

  it("rejects invalid room references and disconnected graphs in merged JSON", () => {
    expect(() =>
      parseGeneratedFloorPlan(
        JSON.stringify({ ...semanticPlan, entrance_room: "missing" }),
      ),
    ).toThrow('entrance_room "missing" does not exist');

    expect(() =>
      parseGeneratedFloorPlan(
        JSON.stringify({
          ...semanticPlan,
          links: [{ from: "living", to: "missing", connection: "door" }],
        }),
      ),
    ).toThrow("references an unknown room id");

    expect(() =>
      parseGeneratedFloorPlan(JSON.stringify({ ...semanticPlan, rooms: [] })),
    ).toThrow("rooms must contain between 1 and 32 entries");
  });

  it("continues to parse pasted fenced JSON and repair a placeholder entrance id", () => {
    const pasted = `\`\`\`json\n${JSON.stringify({
      ...semanticPlan,
      entrance_room: "entrance_room",
    })}\n\`\`\``;

    const plan = parsePastedFloorPlan(pasted);

    expect(plan.rooms).toHaveLength(3);
    expect(plan.warnings[0]).toContain('using existing room "living" instead');
  });
});

describe("generation service rules", () => {
  it("requires a brief and caps it at 1,200 characters without calling the AI", async () => {
    const requests = stubPasses([]);
    const empty = await generateFloorPlanFromPrompt("   ");
    expect(!empty.ok && empty.error.message).toBe("Describe the rooms and dimensions you want first.");
    const long = await generateFloorPlanFromPrompt("x".repeat(1201));
    expect(!long.ok && long.error.message).toBe("Keep the floor-plan description under 1,200 characters.");
    expect((await generateFloorPlanFromPrompt("x".repeat(1200))).ok).toBe(false); // accepted length, but no scripted output
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every((r) => r.prompt.length > 0)).toBe(true);
  });

  it("trims the brief and uses numContext 8192, a 300 s timeout, and per-pass token budgets", async () => {
    const requests = stubPasses([roomProgram, linksResponse]);
    await generate("  a three room home  ");
    expect(requests[0].prompt).toContain("User request: a three room home");
    expect(requests.map((r) => r.operation)).toEqual(["floorplan-pass-1-room-program", "floorplan-pass-2-circulation"]);
    expect(requests.map((r) => r.numPredict)).toEqual([2048, 1536]);
    expect(requests.map((r) => r.maxOutputTokens)).toEqual([2048, 1536]);
    expect(requests.every((r) => r.numContext === 8192 && r.timeoutMs === 300_000)).toBe(true);
  });

  it("streams progress markers in order", async () => {
    stubPasses([roomProgram, linksResponse]);
    const chunks: string[] = [];
    await generate("a home", { onChunk: (c) => chunks.push(c) });
    const text = chunks.join("");
    const order = ["pass-1-room-program: attempt 1/5", "Room program validated.", "pass-2-circulation: attempt 1/5", "Connected room graph validated."];
    let at = -1;
    for (const marker of order) {
      const next = text.indexOf(marker);
      expect(next, marker).toBeGreaterThan(at);
      at = next;
    }
  });

  it("treats a provider error as a failed attempt and succeeds on a later one", async () => {
    let calls = 0;
    const outputs: unknown[] = [roomProgram, linksResponse];
    setFakeAiBehavior(() => {
      calls += 1;
      if (calls === 1) throw new AppError("UPSTREAM_UNAVAILABLE", "Ollama is restarting");
      return { text: JSON.stringify(outputs.shift()), provider: "ollama", model: "fake" };
    });
    const plan = await generate("a home");
    expect(plan.rooms).toHaveLength(3);
    expect(calls).toBe(3);
  });

  it("fails the pass (and says why) when the user declines another retry batch", async () => {
    stubPasses([roomProgram, ...Array(5).fill({ links: [] })]);
    const decline = vi.fn(async () => false);
    await expect(generate("a home", { onRetryLimit: decline })).rejects.toThrow("Stopped after 5 failed attempts for pass-2-circulation");
    expect(decline).toHaveBeenCalledTimes(1);
  });

  it("a cancel stops immediately with CANCELLED instead of retrying", async () => {
    const controller = new AbortController();
    let calls = 0;
    setFakeAiBehavior(() => {
      calls += 1;
      controller.abort();
      throw new AppError("CANCELLED", "cancelled");
    });
    const r = await generateFloorPlanFromPrompt("a home", { signal: controller.signal });
    expect(!r.ok && r.error.code).toBe("CANCELLED");
    expect(calls).toBe(1);
  });

  it("pasting a semantic plan never calls the AI", () => {
    const requests = stubPasses([]);
    const plan = parsePastedFloorPlan(JSON.stringify(semanticPlan));
    expect(plan.rooms).toHaveLength(3);
    expect(requests).toHaveLength(0);
  });

  it("returns a validation error (not a throw) for unreadable pasted text", () => {
    const r = parsePastedPlan("not json at all");
    expect(!r.ok && r.error.code).toBe("VALIDATION");
  });
});
