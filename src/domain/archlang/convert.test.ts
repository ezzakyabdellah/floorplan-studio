import { describe, expect, it } from "vitest";
import { archlangToPlan, type ArchCompiled } from "./convert";

let n = 0;
const ids = () => `id-${(n += 1)}`;

// A 3048 mm (10 ft) square room: a door in the middle of the north wall, a window in the middle of the east wall.
const compiled: ArchCompiled = {
  walls: [
    {
      thickness: 152.4,
      closed: true,
      points: [{ x: 0, y: 0 }, { x: 3048, y: 0 }, { x: 3048, y: 3048 }, { x: 0, y: 3048 }],
      openings: [
        { at: { x: 1524, y: 0 }, width: 914.4 },
        { at: { x: 3048, y: 1524 }, width: 1219.2 },
      ],
    },
  ],
  openings: [
    { kind: "door", x: 1524, y: 0, width: 914.4 },
    { kind: "window", x: 3048, y: 1524, width: 1219.2 },
  ],
  rooms: [{ id: "main", uses: ["living"], x: 0, y: 0, width: 3048, height: 3048, area: 9.29 }],
};

describe("archlangToPlan", () => {
  it("converts millimetres to feet and splits a closed ring into one wall per edge", () => {
    const { walls } = archlangToPlan(compiled, ids);
    expect(walls).toHaveLength(4);
    expect(walls[0]).toMatchObject({ x1: 0, y1: 0, x2: 10, y2: 0, thickness: 0.5 });
    expect(walls[2]).toMatchObject({ x1: 10, y1: 10, x2: 0, y2: 10 });
  });

  it("places openings on the nearest wall with a 0..1 position and the right kind", () => {
    const { walls, openings } = archlangToPlan(compiled, ids);
    const door = openings.find((o) => o.type === "door")!;
    const window = openings.find((o) => o.type === "window")!;
    expect(door).toMatchObject({ wallId: walls[0].id, positionOnWall: 0.5, width: 3 });
    expect(window).toMatchObject({ wallId: walls[1].id, positionOnWall: 0.5, width: 4 });
  });

  it("treats a cut with no door/window row as a doorway", () => {
    const { openings } = archlangToPlan({ ...compiled, openings: [] }, ids);
    expect(openings.map((o) => o.type)).toEqual(["door", "door"]);
  });

  it("does not duplicate a cut that two walls both list", () => {
    const twice = { ...compiled, walls: [compiled.walls[0], compiled.walls[0]] };
    expect(archlangToPlan(twice, ids).openings).toHaveLength(2);
  });

  it("carries rooms in metres with a zone from the room's use", () => {
    const { rooms } = archlangToPlan(compiled, ids);
    expect(rooms[0]).toMatchObject({ id: "main", type: "living", zone: "front", width_m: 3.048, area_m2: 9.29 });
  });

  it("returns nothing for an empty plan", () => {
    expect(archlangToPlan({ walls: [], openings: [], rooms: [] }, ids)).toEqual({ walls: [], openings: [], rooms: [] });
  });
});
