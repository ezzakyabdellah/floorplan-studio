import { describe, expect, it } from "vitest";
import { furnitureAsset } from "../furniture/catalog";
import { getSceneBounds } from "./geometry";
import { createDefaultScene } from "./defaultScene";
import { mergeIntervals, wallPieces, wallSegments } from "./extrusion";
import { cameraFraming, fogRange, SCENE_PALETTES } from "./sceneEnvironment";
import type { Opening, Wall } from "./types";

const wall = (over: Partial<Wall> = {}): Wall => ({ id: "w", x1: 0, y1: 0, x2: 20, y2: 0, thickness: 0.5, height: 8, ...over });
const opening = (over: Partial<Opening>): Opening => ({ id: "o", wallId: "w", type: "door", positionOnWall: 0.5, width: 3, ...over });

describe("mergeIntervals", () => {
  it("sorts, merges overlapping and touching spans, and drops degenerate ones", () => {
    expect(
      mergeIntervals([
        { start: 5, end: 7 },
        { start: 1, end: 3 },
        { start: 2.5, end: 4 },
        { start: 4, end: 4.005 },
        { start: 7, end: 8 },
      ]),
    ).toEqual([
      { start: 1, end: 4 },
      { start: 5, end: 8 },
    ]);
  });
});

describe("wallSegments", () => {
  it("a wall with no openings is one solid run", () => {
    expect(wallSegments(wall(), [])).toEqual({ solid: [{ start: 0, end: 20 }], doors: [], windows: [] });
  });

  it("cuts a door out of the middle", () => {
    const s = wallSegments(wall(), [opening({})]);
    expect(s.doors).toEqual([{ start: 8.5, end: 11.5 }]);
    expect(s.solid).toEqual([
      { start: 0, end: 8.5 },
      { start: 11.5, end: 20 },
    ]);
  });

  it("clamps an opening at the wall end and skips zero-length solids", () => {
    const s = wallSegments(wall({ x2: 4 }), [opening({ positionOnWall: 1, width: 3 })]); // 2.5..4 after clamp
    expect(s.doors).toEqual([{ start: 2.5, end: 4 }]);
    expect(s.solid).toEqual([{ start: 0, end: 2.5 }]);
    const all = wallSegments(wall({ x2: 3 }), [opening({ width: 3 })]); // gap covers the entire wall
    expect(all.solid).toEqual([]);
  });

  it("merges overlapping openings of the same type", () => {
    const s = wallSegments(wall(), [opening({ id: "a", positionOnWall: 0.4, type: "window", width: 4 }), opening({ id: "b", positionOnWall: 0.45, type: "window", width: 4 })]);
    expect(s.windows).toHaveLength(1);
    expect(s.windows[0].start).toBeCloseTo(6);
    expect(s.windows[0].end).toBeCloseTo(11);
  });

  it("lets a door win where it overlaps a window", () => {
    const s = wallSegments(wall(), [opening({ id: "d", positionOnWall: 0.5, width: 4 }), opening({ id: "w", type: "window", positionOnWall: 0.55, width: 4 })]);
    expect(s.doors).toEqual([{ start: 8, end: 12 }]);
    expect(s.windows).toEqual([{ start: 12, end: 13 }]);
    expect(s.solid).toEqual([
      { start: 0, end: 8 },
      { start: 13, end: 20 },
    ]);
  });

  it("returns nothing for a zero-length wall and ignores other walls' openings", () => {
    expect(wallSegments(wall({ x2: 0 }), [opening({})]).solid).toEqual([]);
    expect(wallSegments(wall(), [opening({ wallId: "other" })]).doors).toEqual([]);
  });
});

describe("wallPieces", () => {
  it("builds a door lintel above 6.8 ft and a door slab to fill the gap", () => {
    const { pieces, fills } = wallPieces(wall(), [opening({})]);
    const header = pieces.find((p) => p.kind === "door-header")!;
    expect(header.height).toBeCloseTo(1.2);
    expect(header.y).toBeCloseTo(6.8 + 0.6);
    expect(header.x).toBeCloseTo(0); // centred on the wall
    expect(fills).toEqual([{ kind: "door", x: expect.closeTo(0), y: expect.closeTo(3.4), width: 3, height: 6.8 }]);
    expect(pieces.filter((p) => p.kind === "solid")).toHaveLength(2);
  });

  it("builds a window sill (3 ft) and header above 6.8 ft", () => {
    const { pieces, fills } = wallPieces(wall(), [opening({ type: "window", width: 4 })]);
    const sill = pieces.find((p) => p.kind === "window-sill")!;
    const header = pieces.find((p) => p.kind === "window-header")!;
    expect(sill.height).toBe(3);
    expect(header.y - header.height / 2).toBeCloseTo(6.8);
    expect(fills[0]).toMatchObject({ kind: "window", height: expect.closeTo(3.8) });
  });

  it("omits lintels that would be thinner than 0.05 ft on short walls", () => {
    const { pieces } = wallPieces(wall({ height: 6.82 }), [opening({})]);
    expect(pieces.some((p) => p.kind === "door-header")).toBe(false);
    const low = wallPieces(wall({ height: 2 }), [opening({ type: "window" })]);
    expect(low.pieces.some((p) => p.kind === "window-header")).toBe(false);
    expect(low.fills[0].height).toBeGreaterThan(0);
  });

  it("returns nothing for degenerate walls", () => {
    expect(wallPieces(wall({ x2: 0.04 }), [])).toEqual({ pieces: [], fills: [] });
  });
});

describe("environment and camera", () => {
  it("night pushes the fog far plane out (4.8 vs 3.8 span factor)", () => {
    expect(fogRange(20, "sunny")).toEqual({ near: 34, far: 76 });
    expect(fogRange(20, "night")).toEqual({ near: 34, far: 96 });
    expect(SCENE_PALETTES.night.shadowOpacity).toBeGreaterThan(SCENE_PALETTES.sunny.shadowOpacity);
  });

  it("frames the default plan from the south-east, looking at its centre", () => {
    const f = cameraFraming(getSceneBounds(createDefaultScene().walls));
    expect(f.target).toEqual([10, 2.5, 7.5]);
    expect(f.position[0]).toBeCloseTo(10 + 19 * 0.55);
    expect(f.position[1]).toBeCloseTo(14.4);
    expect(f.position[2]).toBeCloseTo(7.5 + 19 * 0.85);
  });

  it("never frames closer than the minimum distance for tiny plans", () => {
    const f = cameraFraming(getSceneBounds([wall({ x2: 2 })]));
    expect(f.position[1]).toBe(12);
    expect(f.position[0] - f.target[0]).toBeCloseTo(16 * 0.55);
  });
});

describe("furniture asset map", () => {
  it("maps kinds to a glTF and catalog bounds; some kinds fall back to procedural", () => {
    expect(furnitureAsset("bed")).toEqual({ gltf: "/models/furniture/kaykit/bed_double_A.gltf", width: 5.2, depth: 6.8, height: 2.4 });
    expect(furnitureAsset("wardrobe").gltf).toBeUndefined();
  });
});
