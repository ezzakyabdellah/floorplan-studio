import { describe, expect, it } from "vitest";
import { createDefaultScene } from "../floorplan/defaultScene";
import type { Furniture, Opening, Wall } from "../floorplan/types";
import {
  buildFurniturePrompt,
  furnitureResponseSchema,
  mergeWithGeometry,
  recoverCompleteFurnitureRows,
  suggestionsFromRows,
} from "./aiLayout";
import { suggestFurnitureLayout } from "./geometryPlanner";
import { validateFurnitureSuggestions } from "./placementValidator";
import { inferFurnitureRooms } from "./roomInference";

const wall = (id: string, x1: number, y1: number, x2: number, y2: number, height = 8): Wall => ({ id, x1, y1, x2, y2, thickness: 0.5, height });
const counter = () => {
  let n = 0;
  return () => `f${++n}`;
};

// Two rooms side by side: left (bedroom) 0..12, right (living) 12..26, both 10 ft deep.
const twoRoomWalls = [wall("t", 0, 0, 26, 0), wall("b", 26, 10, 0, 10), wall("l", 0, 10, 0, 0), wall("r", 26, 0, 26, 10), wall("m", 12, 0, 12, 10)];
const doors: Opening[] = [
  { id: "d1", wallId: "m", type: "door", positionOnWall: 0.5, width: 3 },
  { id: "d2", wallId: "b", type: "door", positionOnWall: 0.8, width: 3 },
];

const piece = (over: Partial<Furniture>): Furniture => ({
  id: "x",
  roomId: 0,
  kind: "bed",
  source: "local-llm",
  roomLabel: "",
  x: 6,
  y: 5,
  width: 3,
  depth: 3,
  height: 2,
  rotation: 0,
  confidence: 0.9,
  ...over,
});

describe("room inference", () => {
  it("finds nothing without walls and a single room in the default scene", () => {
    expect(inferFurnitureRooms([], [])).toEqual({ rooms: [], cellSize: 0 });
    const scene = createDefaultScene();
    const { rooms, cellSize } = inferFurnitureRooms(scene.walls, scene.openings);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({ id: 0, kind: "bedroom", label: "Bedroom 1", doorCount: 1 });
    expect(cellSize).toBeGreaterThanOrEqual(0.18);
    expect(cellSize).toBeLessThanOrEqual(0.5);
  });

  it("splits a partitioned plan into rooms and classifies them", () => {
    const { rooms } = inferFurnitureRooms(twoRoomWalls, doors);
    expect(rooms.map((r) => [r.kind, r.label])).toEqual([
      ["bedroom", "Bedroom 1"],
      ["living", "Living room"],
    ]);
    expect(rooms[0].maxX).toBeLessThan(12);
    expect(rooms[1].minX).toBeGreaterThan(12);
  });

  it("ignores open (unenclosed) wall sets", () => {
    const open = [wall("a", 0, 0, 10, 0), wall("b", 10, 0, 10, 10), wall("c", 10, 10, 0, 10)];
    expect(inferFurnitureRooms(open, []).rooms).toHaveLength(0);
  });
});

describe("geometry planner", () => {
  it("is empty for no walls and furnishes each usable room by kind", () => {
    expect(suggestFurnitureLayout([], [], counter()).furniture).toEqual([]);
    const plan = suggestFurnitureLayout(twoRoomWalls, doors, counter());
    const byRoom = (label: string) => plan.furniture.filter((f) => f.roomLabel === label).map((f) => f.kind);
    expect(byRoom("Bedroom 1")).toEqual(["bed", "nightstand", "nightstand", "wardrobe"]);
    expect(byRoom("Living room")).toEqual(["sofa", "coffee-table", "media-console"]);
    expect(plan.furniture.every((f) => f.source === "geometry")).toBe(true);
  });

  it("uses the injected id generator and produces valid placements", () => {
    const plan = suggestFurnitureLayout(twoRoomWalls, doors, counter());
    expect(plan.furniture.map((f) => f.id)).toEqual(plan.furniture.map((_, i) => `f${i + 1}`));
    // Every geometry placement passes the same validator the AI output must pass.
    expect(validateFurnitureSuggestions(twoRoomWalls, doors, plan.furniture)).toHaveLength(plan.furniture.length);
  });
});

describe("placement validator", () => {
  const ok = piece({});
  const validate = (items: Furniture[], openings: Opening[] = doors) => validateFurnitureSuggestions(twoRoomWalls, openings, items);

  it("accepts a clear placement and rewrites the room label", () => {
    const [accepted] = validate([{ ...ok, x: 4, y: 5, roomLabel: "wrong" }]);
    expect(accepted.roomLabel).toBe("Bedroom 1");
  });

  it("rejects unknown rooms and non-finite or undersized pieces", () => {
    expect(validate([piece({ roomId: 9 })])).toHaveLength(0);
    expect(validate([piece({ x: Number.NaN })])).toHaveLength(0);
    expect(validate([piece({ width: 0.5 })])).toHaveLength(0);
    expect(validate([piece({ height: 0.2 })])).toHaveLength(0);
  });

  it("rejects pieces outside the room, across a wall, or too big for it", () => {
    expect(validate([piece({ x: 11.5 })])).toHaveLength(0); // pokes through the partition
    expect(validate([piece({ x: 30 })])).toHaveLength(0);
    expect(validate([piece({ x: 6, y: 5, width: 10, depth: 3 })])).toHaveLength(0); // > 78% of the room width
    expect(validate([piece({ height: 11 })])).toHaveLength(0); // > 92% of the 8 ft wall
  });

  it("rejects pieces blocking a door approach", () => {
    // d2 is on the south wall at 80% => x = 26 - 0.8*26 = 5.2, y = 10
    expect(validate([piece({ x: 5.2, y: 7.9 })])).toHaveLength(0);
    expect(validate([piece({ x: 5.2, y: 7.9 })], [])).toHaveLength(1); // fine once the door is gone
  });

  it("rejects overlaps within a room but not across rooms", () => {
    const a = piece({ id: "a", x: 4, y: 3 });
    expect(validate([a, piece({ id: "b", x: 5.5, y: 3 })]).map((p) => p.id)).toEqual(["a"]);
    expect(validate([a, piece({ id: "c", roomId: 1, x: 20, y: 3 })]).map((p) => p.id)).toEqual(["a", "c"]);
  });

  it("treats a 90° rotation as swapping width and depth", () => {
    const long = piece({ x: 4, y: 5, width: 7, depth: 1.2 });
    expect(validate([long])).toHaveLength(1);
    expect(validate([{ ...long, rotation: Math.PI / 2, y: 5 }])).toHaveLength(0); // now 7 ft tall in a 10 ft room: >78%
  });

  it("rejects circulation rooms", () => {
    // A long narrow room with three doors is classified as a hallway.
    const hall = [wall("t", 0, 0, 30, 0), wall("b", 30, 2.5, 0, 2.5), wall("l", 0, 2.5, 0, 0), wall("r", 30, 0, 30, 2.5)];
    const hallDoors: Opening[] = [0.2, 0.5, 0.8].map((p, i) => ({ id: `h${i}`, wallId: "b", type: "door", positionOnWall: p, width: 3 }));
    const { rooms } = inferFurnitureRooms(hall, hallDoors);
    expect(rooms[0].kind).toBe("circulation");
    expect(validateFurnitureSuggestions(hall, [], [piece({ x: 15, y: 1.25, width: 1, depth: 1 })])).toHaveLength(0);
  });

  it("processes at most 80 suggestions", () => {
    // 100 tiny pieces on a grid inside the living room, none overlapping or blocking.
    const items: Furniture[] = [];
    for (let i = 0; i < 100; i += 1) {
      items.push(piece({ id: `p${i}`, roomId: 1, width: 0.7, depth: 0.7, height: 1, x: 13.4 + (i % 10) * 1.1, y: 1.4 + Math.floor(i / 10) * 0.85 }));
    }
    const accepted = validate(items, []);
    expect(accepted.length).toBeGreaterThan(0);
    expect(accepted.length).toBeLessThanOrEqual(80);
    expect(accepted.every((p) => Number(p.id.slice(1)) < 80)).toBe(true);
  });

  it("returns nothing for an empty wall list and clamps confidence", () => {
    expect(validateFurnitureSuggestions([], [], [ok])).toEqual([]);
    expect(validate([piece({ x: 4, confidence: 7 })])[0].confidence).toBe(1);
  });
});

describe("AI response parsing", () => {
  it("accepts compact rows, bare arrays, and object rows", () => {
    expect(furnitureResponseSchema.parse({ furniture: [[0, "bed", 5, 5, 90]] })).toEqual([{ roomId: 0, kind: "bed", x: 5, y: 5, rotationDeg: 90, confidence: undefined }]);
    expect(furnitureResponseSchema.parse([[1, "sofa", 1, 2, 0, 0.5]])[0]).toMatchObject({ roomId: 1, confidence: 0.5 });
    expect(furnitureResponseSchema.parse({ furniture: [{ roomId: 2, kind: "desk", x: 1, y: 2, rotationDeg: 0 }, "junk"] })).toHaveLength(2);
    expect(furnitureResponseSchema.safeParse({ nope: 1 }).success).toBe(false);
    expect(furnitureResponseSchema.safeParse("text").success).toBe(false);
  });

  it("recovers only complete rows from truncated output", () => {
    const text = '{"furniture":[[0,"bed",10.5,10,0],[1,"sofa",20,5,-90],[2,"desk",3,4';
    expect(recoverCompleteFurnitureRows(text)).toEqual({
      furniture: [
        [0, "bed", 10.5, 10, 0],
        [1, "sofa", 20, 5, -90],
      ],
    });
    expect(recoverCompleteFurnitureRows("no rows here")).toBeUndefined();
  });

  it("builds a prompt containing every room, wall, and opening", () => {
    const { rooms } = inferFurnitureRooms(twoRoomWalls, doors);
    const prompt = buildFurniturePrompt(twoRoomWalls, doors, rooms);
    expect(prompt).toContain("Allowed kinds: bed, nightstand");
    expect(prompt).toContain("Room 0 (bedroom)");
    expect(prompt).toContain("Room 1 (living)");
    for (const w of twoRoomWalls) expect(prompt).toContain(`Wall ${w.id}:`);
    expect(prompt).toContain("door on wall m, position 0.500, width 3.0 ft, center (12.0, 5.0)");
  });
});

describe("suggestionsFromRows", () => {
  const { rooms } = inferFurnitureRooms(twoRoomWalls, doors);

  it("drops bad rows, assigns catalog sizes, and converts degrees to radians", () => {
    const out = suggestionsFromRows(
      [
        { roomId: 0, kind: "bed", x: 5, y: 5, rotationDeg: 90 },
        { roomId: 0, kind: "piano", x: 5, y: 5, rotationDeg: 0 },
        { roomId: 7, kind: "bed", x: 5, y: 5, rotationDeg: 0 },
        { roomId: 0.5, kind: "bed", x: 5, y: 5, rotationDeg: 0 },
        { roomId: 1, kind: "sofa", x: "20", y: 5, rotationDeg: 0 },
        { roomId: 1, kind: "sofa", x: 20, y: 5, rotationDeg: 0, confidence: 3 },
      ],
      rooms,
      "gemini",
      counter(),
    );
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ kind: "bed", source: "gemini", width: 5.2, depth: 6.8, roomLabel: "Bedroom 1" });
    expect(out[0].rotation).toBeCloseTo(Math.PI / 2);
    expect(out[0].confidence).toBe(rooms[0].confidence);
    expect(out[1].confidence).toBe(1);
  });
});

describe("mergeWithGeometry", () => {
  // Roomier plan (16 ft deep) so catalog-sized pieces fit: bedroom 0..14, living 14..28, one door in the partition.
  const bigWalls = [wall("t", 0, 0, 28, 0), wall("b", 28, 16, 0, 16), wall("l", 0, 16, 0, 0), wall("r", 28, 0, 28, 16), wall("m", 14, 0, 14, 16)];
  const bigDoors: Opening[] = [{ id: "d", wallId: "m", type: "door", positionOnWall: 0.5, width: 3 }];
  const { rooms } = inferFurnitureRooms(bigWalls, bigDoors);
  const geometry = suggestFurnitureLayout(bigWalls, bigDoors, counter());
  const ids = counter();

  it("sets up two rooms", () => {
    expect(rooms.map((r) => r.kind)).toEqual(["bedroom", "living"]);
  });

  it("nudges an unsafe suggestion to the nearest geometry spot of the same kind and room", () => {
    const bad = suggestionsFromRows([{ roomId: 0, kind: "nightstand", x: 13.8, y: 8, rotationDeg: 0 }], rooms, "local-llm", ids); // through the partition
    expect(validateFurnitureSuggestions(bigWalls, bigDoors, bad)).toHaveLength(0);
    const merged = mergeWithGeometry(bigWalls, bigDoors, bad, geometry);
    const nightstands = merged.filter((f) => f.kind === "nightstand" && f.source === "local-llm");
    expect(nightstands).toHaveLength(1);
    const spots = geometry.furniture.filter((f) => f.kind === "nightstand" && f.roomId === 0);
    expect(spots.some((g) => Math.abs(g.x - nightstands[0].x) < 1e-9 && Math.abs(g.y - nightstands[0].y) < 1e-9)).toBe(true);
  });

  it("completes the plan with geometry pieces but never a second primary item for a room the AI covered", () => {
    const ai = suggestionsFromRows([{ roomId: 0, kind: "bed", x: 6, y: 8, rotationDeg: 0 }], rooms, "local-llm", ids);
    const merged = mergeWithGeometry(bigWalls, bigDoors, ai, geometry);
    expect(merged.filter((f) => f.roomId === 0 && f.kind === "bed")).toHaveLength(1);
    expect(merged.find((f) => f.kind === "bed")?.source).toBe("local-llm");
    expect(merged.some((f) => f.roomId === 1 && f.kind === "sofa" && f.source === "geometry")).toBe(true); // uncovered room is filled in
  });

  it("throws when nothing fits safely", () => {
    const hopeless = suggestionsFromRows([{ roomId: 0, kind: "bed", x: 500, y: 500, rotationDeg: 0 }], rooms, "local-llm", ids);
    expect(() => mergeWithGeometry(bigWalls, bigDoors, hopeless, { ...geometry, furniture: [] })).toThrow("did not fit safely");
  });
});
