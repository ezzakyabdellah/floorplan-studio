import { describe, expect, it, vi } from "vitest";
import { defaultWindowCounts } from "../layout/rules";
import { assembleSemanticPlan, type RoomProgram } from "../layout/semanticPlan.schema";
import { solveFloorPlanLayout, type SemanticLink, type SolvedRoom } from "../layout/solver";
import { emitArchlang, usesWord } from "./emit";

vi.spyOn(console, "warn").mockImplementation(() => {});

const program: RoomProgram = {
  grid_unit_m: 0.5,
  entrance_room: "hall",
  rooms: [
    { id: "hall", type: "hallway", area_m2: 8, zone: "core" },
    { id: "living", type: "living_room", area_m2: 25, zone: "front" },
    { id: "kitchen", type: "kitchen", area_m2: 12, zone: "service" },
    { id: "bed 1", type: "bedroom", area_m2: 14, zone: "private" },
    { id: "bath", type: "bathroom", area_m2: 6, zone: "service" },
  ],
};
const links: SemanticLink[] = [
  { from: "hall", to: "living", connection: "open" },
  { from: "living", to: "kitchen", connection: "open" },
  { from: "hall", to: "bed 1", connection: "door" },
  { from: "hall", to: "bath", connection: "door" },
];
const plan = assembleSemanticPlan(program, links, defaultWindowCounts(program));
const solved = solveFloorPlanLayout(plan);

describe("emitArchlang", () => {
  const result = emitArchlang(solved.rooms, plan, 'My "flat"');
  if (!result.ok) throw new Error(result.reason);
  const lines = result.source.split("\n");

  it("writes absolute rooms from the solved rectangles, with ids ArchLang accepts", () => {
    expect(lines[0]).toBe(`plan "My 'flat'" {`);
    expect(lines.filter((l) => l.startsWith("  room ")).length).toBe(5);
    expect(result.source).toContain("room id=bed_1 at (");
    expect(result.source).toMatch(/room id=living at \(\d+,\d+\) size \d+x\d+ uses living/);
  });

  it("derives walls and opens only the open/arch links", () => {
    expect(result.source).toMatch(/walls from rooms exterior 200 partition 100 \{ open between hall and living open between living and kitchen \}/);
  });

  it("puts the front door on an exterior edge of the entrance room", () => {
    expect(result.source).toMatch(/door on hall\.(top|left|bottom|right) at center width 900 swing into hall/);
  });

  it("adds one interior door per door link", () => {
    expect(result.source).toMatch(/door between hall and bed_1 at center width \d+ swing into bed_1/);
    expect(result.source).toMatch(/door between hall and bath at center width \d+ swing into bath/);
  });

  it("only puts windows on edges that no other room touches, at most one per edge", () => {
    const windows = lines.filter((l) => l.startsWith("  window "));
    expect(windows.length).toBeGreaterThan(0);
    const edges = windows.map((w) => /on (\w+\.\w+)/.exec(w)![1]);
    expect(new Set(edges).size).toBe(edges.length);
    expect(edges).not.toContain(`hall.${/door on hall\.(\w+)/.exec(result.source)![1]}`); // the front door's edge
  });

  it("shifts the plan so its top-left is the origin", () => {
    const shifted: SolvedRoom[] = solved.rooms.map((r) => ({ ...r, x_m: r.x_m + 10, y_m: r.y_m + 7 }));
    const out = emitArchlang(shifted, plan);
    expect(out.ok && out.source).toBe(result.source.replace('"My \'flat\'"', '"Generated plan"'));
  });
});

describe("emitArchlang failures", () => {
  it("refuses an empty plan", () => {
    expect(emitArchlang([], plan)).toEqual({ ok: false, reason: "There are no rooms to draw." });
  });

  it("refuses when the entrance room was not solved", () => {
    const out = emitArchlang(solved.rooms.filter((r) => r.id !== "hall"), plan);
    expect(out.ok).toBe(false);
  });
});

describe("usesWord", () => {
  it("maps room types to ArchLang uses", () => {
    expect(usesWord("living_room")).toBe("living");
    expect(usesWord("bathroom")).toBe("bath");
    expect(usesWord("master_bedroom")).toBe("bedroom");
    expect(usesWord("hallway")).toBe("hall");
    expect(usesWord("sunroom")).toBeNull();
  });
});
