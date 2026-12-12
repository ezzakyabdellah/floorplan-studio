import { describe, expect, it } from "vitest";
import { designSpaces, inferFurnitureRooms, roomAtPoint, ZONE_ROOM_ID_BASE } from "../furniture/roomInference";
import { roomStateFromScene } from "../room/roomState";
import { addZone, deleteArea, normalizeAreaName, renameArea, setRoomName } from "./areas";
import { sanitizeScene } from "./sceneFile";
import type { FloorPlanDoc, Opening, Wall } from "./types";

const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Wall => ({ id, x1, y1, x2, y2, thickness: 0.5, height: 8 });
const ids = () => {
  let n = 0;
  return () => `a${++n}`;
};

// Left room 0..12 and right room 12..26, both 10 ft deep.
const walls = [wall("t", 0, 0, 26, 0), wall("b", 26, 10, 0, 10), wall("l", 0, 10, 0, 0), wall("r", 26, 0, 26, 10), wall("m", 12, 0, 12, 10)];
const openings: Opening[] = [{ id: "d1", wallId: "m", type: "door", positionOnWall: 0.5, width: 3 }];
const doc = (): FloorPlanDoc => ({ version: 1, walls, openings });

describe("room names", () => {
  it("overrides the guessed label of the room containing the anchor", () => {
    const named = setRoomName(doc(), { x: 6, y: 5 }, "Master suite", ids());
    const { rooms } = inferFurnitureRooms(named.walls, named.openings, named.areas);
    expect(rooms.map((r) => r.label)).toEqual(["Master suite", "Living room"]);
    expect(rooms[0]).toMatchObject({ named: true });
    expect(rooms[1]!.named).toBeUndefined();
  });

  it("replaces an earlier name for the same room instead of stacking", () => {
    let d = setRoomName(doc(), { x: 4, y: 4 }, "Nursery", ids());
    d = setRoomName(d, { x: 8, y: 6 }, "  Guest   room ", ids());
    expect(d.areas).toHaveLength(1);
    expect(d.areas![0]).toMatchObject({ type: "room", name: "Guest room", x: 8, y: 6 });
  });

  it("clears a name when given a blank one, and ignores points outside any room", () => {
    const named = setRoomName(doc(), { x: 6, y: 5 }, "Study", ids());
    expect(setRoomName(named, { x: 6, y: 5 }, "   ", ids()).areas).toEqual([]);
    const outside = doc();
    expect(setRoomName(outside, { x: -20, y: -20 }, "Nowhere", ids())).toBe(outside);
  });

  it("resolves a point to its named room", () => {
    const named = setRoomName(doc(), { x: 20, y: 5 }, "Lounge", ids());
    expect(roomAtPoint(named.walls, named.openings, named.areas ?? [], 20, 5)).toMatchObject({ label: "Lounge", named: true });
    expect(roomAtPoint(named.walls, named.openings, named.areas ?? [], 12, 5)).toBeNull(); // on the shared wall
  });

  it("keeps a named hallway-shaped room selectable (named rooms are flagged)", () => {
    const hall = setRoomName(doc(), { x: 6, y: 5 }, "Hall", ids());
    expect(inferFurnitureRooms(hall.walls, hall.openings, hall.areas).rooms[0]).toMatchObject({ label: "Hall", named: true });
  });
});

describe("zones", () => {
  it("normalises corners given in any order", () => {
    const r = addZone(doc(), { x: 8, y: 9 }, { x: 2, y: 3 }, "Dining area", ids());
    expect(r.id).toBe("a1");
    expect(r.doc.areas![0]).toEqual({ id: "a1", type: "zone", name: "Dining area", minX: 2, minY: 3, maxX: 8, maxY: 9 });
  });

  it("rejects blank names and zones under a foot on a side", () => {
    expect(addZone(doc(), { x: 0, y: 0 }, { x: 5, y: 5 }, " ", ids()).id).toBeNull();
    expect(addZone(doc(), { x: 0, y: 0 }, { x: 0.5, y: 5 }, "Sliver", ids()).id).toBeNull();
  });

  it("does not change how rooms are detected", () => {
    const r = addZone(doc(), { x: 1, y: 1 }, { x: 6, y: 6 }, "Reading nook", ids());
    const { rooms } = inferFurnitureRooms(r.doc.walls, r.doc.openings, r.doc.areas);
    expect(rooms.map((x) => x.label)).toEqual(["Bedroom 1", "Living room"]);
  });
});

describe("rename and delete", () => {
  it("renames, ignores blank names, and deletes by id", () => {
    const z = addZone(doc(), { x: 0, y: 0 }, { x: 4, y: 4 }, "Nook", ids());
    const renamed = renameArea(z.doc, z.id!, "Play corner");
    expect(renamed.areas![0]!.name).toBe("Play corner");
    expect(renameArea(renamed, z.id!, "  ")).toBe(renamed);
    expect(deleteArea(renamed, z.id!).areas).toEqual([]);
  });

  it("caps and cleans names", () => {
    expect(normalizeAreaName("a\n\tb  c")).toBe("a b c");
    expect(normalizeAreaName("x".repeat(100))).toHaveLength(40);
  });
});

describe("persistence", () => {
  it("round-trips areas through the scene sanitiser", () => {
    const next = ids();
    let d = setRoomName(doc(), { x: 6, y: 5 }, "Study", next);
    d = addZone(d, { x: 14, y: 2 }, { x: 22, y: 8 }, "Dining", next).doc;
    const back = sanitizeScene(JSON.parse(JSON.stringify(d)), next);
    expect(back.areas).toEqual(d.areas);
  });

  it("drops malformed areas and omits the key when none survive", () => {
    const parsed = {
      walls,
      openings,
      areas: [
        { id: "ok", type: "room", name: "Kept", x: 1, y: 2 },
        { id: "ok", type: "room", name: "Duplicate id", x: 1, y: 2 },
        { id: "n", type: "room", name: "", x: 1, y: 2 },
        { id: "z", type: "zone", name: "Tiny", minX: 0, minY: 0, maxX: 0.2, maxY: 5 },
        { id: "q", type: "banana", name: "Odd", x: 1, y: 2 },
        { id: "nan", type: "room", name: "NaN", x: "1", y: 2 },
        "junk",
      ],
    };
    expect(sanitizeScene(parsed, ids()).areas).toEqual([{ id: "ok", type: "room", name: "Kept", x: 1, y: 2 }]);
    expect("areas" in sanitizeScene({ walls, openings }, ids())).toBe(false);
  });
});

describe("zones as Room Design spaces", () => {
  const furnished = (): FloorPlanDoc => {
    const next = ids();
    const d = addZone(doc(), { x: 14, y: 2 }, { x: 22, y: 6 }, "Dining area", next).doc;
    const item = (id: string, x: number, y: number) => ({ id, roomId: 0, kind: "sofa" as const, source: "geometry" as const, roomLabel: "", x, y, width: 3, depth: 2, height: 2.5, rotation: 0, confidence: 1 });
    return { ...d, furniture: [item("in-zone", 18, 4), item("in-room-only", 24, 8), item("left-room", 4, 5)] };
  };

  it("lists zones after the detected rooms, but never in furnishing room detection", () => {
    const d = furnished();
    const spaces = designSpaces(d.walls, d.openings, d.areas);
    expect(spaces.map((r) => r.label)).toEqual(["Bedroom 1", "Living room", "Dining area"]);
    expect(spaces[2]).toMatchObject({ id: ZONE_ROOM_ID_BASE, zone: true, named: true });
    expect(inferFurnitureRooms(d.walls, d.openings, d.areas).rooms).toHaveLength(2);
  });

  it("builds a zone's state from the furniture inside its rectangle", () => {
    const d = furnished();
    const zone = roomStateFromScene(d, ZONE_ROOM_ID_BASE);
    expect(zone.name).toBe("Dining area");
    expect(zone.items.map((i) => i.id)).toEqual(["in-zone"]);
  });

  it("keeps a zone's furniture in its parent room", () => {
    const d = furnished();
    const living = roomStateFromScene(d, 1);
    expect(living.items.map((i) => i.id).sort()).toEqual(["in-room-only", "in-zone"]);
  });
});
