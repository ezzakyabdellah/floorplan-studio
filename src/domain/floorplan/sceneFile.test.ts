import { describe, expect, it } from "vitest";
import { buildSceneFile, parseSceneFile, sanitizeScene, serializeSceneFile } from "./sceneFile";

let n = 0;
const newId = () => `gen-${++n}`;

const wall = { id: "w1", x1: 0, y1: 0, x2: 10, y2: 0 };

describe("parseSceneFile", () => {
  it("rejects invalid JSON and non-scenes with the exact messages", () => {
    expect(() => parseSceneFile("{nope", newId)).toThrow("The selected file is not valid JSON.");
    expect(() => parseSceneFile("{}", newId)).toThrow("This file does not look like a FloorPlan Studio scene.");
    expect(() => parseSceneFile("[]", newId)).toThrow("This file does not look like a FloorPlan Studio scene.");
  });

  it("requires at least one valid wall", () => {
    const raw = JSON.stringify({ walls: [{ x1: 0, y1: 0, x2: 0.01, y2: 0 }, { x1: "a" }, null] });
    expect(() => parseSceneFile(raw, newId)).toThrow("The scene does not contain any valid walls.");
  });

  it("allows an empty scene only for stored projects", () => {
    expect(sanitizeScene({ walls: [] }, newId, { allowEmpty: true }).walls).toEqual([]);
    expect(() => sanitizeScene({ walls: [] }, newId)).toThrow("The scene does not contain any valid walls.");
  });

  it("applies wall defaults, drops duplicate ids, generates missing ids", () => {
    const scene = parseSceneFile(
      JSON.stringify({
        walls: [wall, { ...wall }, { x1: 0, y1: 0, x2: 0, y2: 5, thickness: 0, height: -3 }],
      }),
      newId,
    );
    expect(scene.walls).toHaveLength(2);
    expect(scene.walls[0]).toMatchObject({ thickness: 0.5, height: 8 });
    expect(scene.walls[1].id).toMatch(/^gen-/);
    expect(scene.walls[1]).toMatchObject({ thickness: 0.05, height: 1 });
    expect(scene.name).toBe("Imported Floor Plan");
  });

  it("sanitises openings", () => {
    const scene = parseSceneFile(
      JSON.stringify({
        walls: [wall],
        openings: [
          { id: "o1", wallId: "w1", type: "door", positionOnWall: 5, width: 0.1 },
          { id: "o2", wallId: "missing", type: "door" },
          { id: "o3", wallId: "w1", type: "arch" },
          { id: "o4", wallId: "w1", type: "window", positionOnWall: -1 },
          { id: "o1", wallId: "w1", type: "window" },
        ],
      }),
      newId,
    );
    expect(scene.openings.map((o) => o.id)).toEqual(["o1", "o4"]);
    expect(scene.openings[0]).toMatchObject({ positionOnWall: 0.98, width: 0.5 });
    expect(scene.openings[1]).toMatchObject({ positionOnWall: 0.02, width: 3 });
  });

  it("sanitises furniture and normalises the scale factor", () => {
    const base = { roomId: 2.7, x: 1, y: 1, width: 2, depth: 2, height: 2 };
    const scene = parseSceneFile(
      JSON.stringify({
        walls: [wall],
        furnitureScaleFactor: 99,
        furniture: [
          { ...base, id: "f1", kind: "bed", source: "gemini", confidence: 4 },
          { ...base, id: "f2", kind: "piano" },
          { ...base, id: "f3", kind: "sofa", width: 0 },
          { ...base, id: "f4", kind: "desk", roomId: -5, source: "weird" },
        ],
      }),
      newId,
    );
    expect(scene.furnitureScaleFactor).toBe(3);
    expect(scene.furniture?.map((f) => f.id)).toEqual(["f1", "f4"]);
    expect(scene.furniture?.[0]).toMatchObject({ roomId: 2, source: "gemini", confidence: 1, roomLabel: "Room" });
    expect(scene.furniture?.[1]).toMatchObject({ roomId: 0, source: "geometry", confidence: 0.5 });
  });
});

describe("buildSceneFile / export", () => {
  it("round-trips through serialize and parse", () => {
    const scene = buildSceneFile(
      [{ ...wall, thickness: 0.5, height: 8 }],
      [{ id: "o1", wallId: "w1", type: "door", positionOnWall: 0.5, width: 3 }],
      "Plan",
      [],
      1.5,
    );
    const text = serializeSceneFile(scene);
    expect(text).toContain('\n  "version": 1');
    expect(parseSceneFile(text, newId)).toEqual(scene);
  });
});
