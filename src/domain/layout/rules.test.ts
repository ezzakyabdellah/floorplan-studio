import { describe, expect, it } from "vitest";
import { assertCirculationRules, defaultWindowCounts } from "./rules";
import type { RoomProgram } from "./semanticPlan.schema";

const program: RoomProgram = {
  grid_unit_m: 0.5,
  entrance_room: "hall",
  rooms: [
    { id: "hall", type: "hallway", area_m2: 8, zone: "core" },
    { id: "living", type: "living_room", area_m2: 25, zone: "front" },
    { id: "bed1", type: "bedroom", area_m2: 12, zone: "private" },
    { id: "bed2", type: "bedroom", area_m2: 12, zone: "private" },
    { id: "bath", type: "bathroom", area_m2: 5, zone: "service" },
  ],
};

describe("defaultWindowCounts", () => {
  it("gives wet rooms and circulation none, big rooms two, others one", () => {
    const counts = Object.fromEntries(defaultWindowCounts(program).map((r) => [r.id, r.windows]));
    expect(counts).toEqual({ hall: 0, living: 2, bed1: 1, bed2: 1, bath: 0 });
  });
});

describe("assertCirculationRules", () => {
  const star = [
    { from: "hall", to: "living", connection: "door" as const },
    { from: "hall", to: "bed1", connection: "door" as const },
    { from: "hall", to: "bed2", connection: "door" as const },
    { from: "hall", to: "bath", connection: "door" as const },
  ];

  it("accepts rooms that all open onto circulation", () => {
    expect(() => assertCirculationRules(program, star)).not.toThrow();
  });

  it("rejects a room reachable only through a bedroom", () => {
    const links = [...star.filter((l) => l.to !== "bath"), { from: "bed1", to: "bath", connection: "door" as const }];
    expect(() => assertCirculationRules(program, links)).toThrow(/"bath".*through a bedroom/);
  });

  it("allows an en-suite as long as the bathroom is also reachable otherwise", () => {
    expect(() => assertCirculationRules(program, [...star, { from: "bed1", to: "bath", connection: "door" as const }])).not.toThrow();
  });
});
