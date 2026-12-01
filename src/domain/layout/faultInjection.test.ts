import { describe, expect, it, vi } from "vitest";
import { runComplianceChecks } from "../floorplan/compliance";
import { critiqueFloorPlanLayout } from "./critique";
import { assertCirculationRules, defaultWindowCounts } from "./rules";
import { assembleSemanticPlan, type RoomProgram } from "./semanticPlan.schema";
import { solveFloorPlanLayout, validateSemanticFloorPlan, type SemanticLink } from "./solver";

/**
 * Fault injection: start from a plan that solves cleanly, inject one known fault, and check that the
 * deterministic tooling names it. No model involved, so this guards the generation loop's feedback signals.
 */

const program: RoomProgram = {
  grid_unit_m: 0.5,
  entrance_room: "hall",
  rooms: [
    { id: "hall", type: "hallway", area_m2: 8, zone: "core" },
    { id: "living", type: "living_room", area_m2: 25, zone: "front" },
    { id: "kitchen", type: "kitchen", area_m2: 12, zone: "service" },
    { id: "bed1", type: "bedroom", area_m2: 14, zone: "private" },
    { id: "bed2", type: "bedroom", area_m2: 12, zone: "private" },
    { id: "bath", type: "bathroom", area_m2: 6, zone: "service" },
  ],
};

const links: SemanticLink[] = [
  { from: "hall", to: "living", connection: "door" },
  { from: "living", to: "kitchen", connection: "open" },
  { from: "hall", to: "bed1", connection: "door" },
  { from: "hall", to: "bed2", connection: "door" },
  { from: "hall", to: "bath", connection: "door" },
];

vi.spyOn(console, "warn").mockImplementation(() => {});

const plan = assembleSemanticPlan(program, links, defaultWindowCounts(program));
const solved = solveFloorPlanLayout(plan);

describe("baseline", () => {
  it("solves with no critique findings and passing compliance", () => {
    expect(critiqueFloorPlanLayout(plan, solved)).toEqual([]);
    const report = runComplianceChecks(solved.walls, solved.openings);
    expect(report.failCount).toBe(0);
  });

  it("is deterministic: the same plan solves to the same geometry", () => {
    expect(solveFloorPlanLayout(plan)).toEqual(solved);
  });
});

describe("solved-plan faults", () => {
  it("removing the interior doors raises link-without-opening and unreachable rooms", () => {
    const broken = { ...solved, openings: solved.openings.filter((o) => !o.id.startsWith("ai-link-")) };
    const codes = new Set(critiqueFloorPlanLayout(plan, broken).map((d) => d.code));
    expect(codes).toContain("link-without-opening");
    expect(codes).toContain("unreachable-room");
    const report = runComplianceChecks(broken.walls, broken.openings);
    expect(report.checks.some((c) => c.code === "REACH_ROOM_UNREACHABLE")).toBe(true);
  });

  it("removing the entrance door raises REACH_NO_ENTRANCE", () => {
    const broken = { ...solved, openings: solved.openings.filter((o) => o.id !== "ai-entrance-door") };
    const report = runComplianceChecks(broken.walls, broken.openings);
    expect(report.checks.some((c) => c.code === "REACH_NO_ENTRANCE")).toBe(true);
  });

  it("narrowing a door raises EGRESS_DOOR_NARROW with a fix", () => {
    const narrow = solved.openings.map((o, i) => (i === 0 && o.type === "door" ? { ...o, width: 2 } : o));
    const check = runComplianceChecks(solved.walls, narrow).checks.find((c) => c.code === "EGRESS_DOOR_NARROW");
    expect(check?.fix).toContain("32 in");
  });
});

describe("semantic-plan faults", () => {
  it("a disconnected link graph is rejected by the shared validator", () => {
    expect(() => validateSemanticFloorPlan({ ...plan, links: links.slice(0, 2) })).toThrow();
  });

  it("a room that can only be reached through a bedroom is rejected by the circulation rule", () => {
    const chained = [...links.filter((l) => l.to !== "bath"), { from: "bed1", to: "bath", connection: "door" as const }];
    expect(() => assertCirculationRules(program, chained)).toThrow(/through a bedroom/);
  });
});
