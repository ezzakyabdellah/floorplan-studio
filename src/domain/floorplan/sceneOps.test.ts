import { describe, expect, it } from "vitest";
import { createDefaultScene } from "./defaultScene";
import {
  addFurniture,
  addOpening,
  addWall,
  deleteFurniture,
  deleteOpening,
  deleteWall,
  importPlan,
  updateFurniture,
  updateOpening,
  updateWall,
} from "./sceneOps";

const counter = () => {
  let n = 0;
  return () => `id-${++n}`;
};

describe("default scene", () => {
  it("is a 20x15 rectangle with a front door at 0.32", () => {
    const s = createDefaultScene();
    expect(s.walls.map((w) => w.id)).toEqual(["wall-north", "wall-east", "wall-south", "wall-west"]);
    expect(s.openings).toEqual([{ id: "opening-front-door", wallId: "wall-south", type: "door", positionOnWall: 0.32, width: 3 }]);
  });
});

describe("walls", () => {
  it("adds with defaults, updates, and never mutates the input", () => {
    const doc = createDefaultScene();
    const { doc: next, id } = addWall(doc, { x1: 0, y1: 0, x2: 5, y2: 0 }, counter());
    expect(doc.walls).toHaveLength(4);
    expect(next.walls.at(-1)).toMatchObject({ id, thickness: 0.5, height: 8 });
    expect(updateWall(next, id, { height: 9 }).walls.at(-1)?.height).toBe(9);
  });

  it("deleteWall cascades openings", () => {
    const doc = createDefaultScene();
    const next = deleteWall(doc, "wall-south");
    expect(next.walls).toHaveLength(3);
    expect(next.openings).toHaveLength(0);
  });
});

describe("addOpening", () => {
  it("returns null for a missing or zero-length wall", () => {
    const doc = createDefaultScene();
    expect(addOpening(doc, { wallId: "nope", type: "door", positionOnWall: 0.5 }, counter())).toBeNull();
    const { doc: withZero, id } = addWall(doc, { x1: 1, y1: 1, x2: 1, y2: 1 }, counter());
    expect(addOpening(withZero, { wallId: id, type: "door", positionOnWall: 0.5 }, counter())).toBeNull();
  });

  it("uses type defaults and clamps the position onto the wall", () => {
    const doc = createDefaultScene();
    const win = addOpening(doc, { wallId: "wall-north", type: "window", positionOnWall: 0 }, counter());
    expect(win?.doc.openings.at(-1)).toMatchObject({ width: 4, positionOnWall: 0.1 }); // half = 4/20/2
    const door = addOpening(doc, { wallId: "wall-north", type: "door", positionOnWall: 5 }, counter());
    expect(door?.doc.openings.at(-1)?.positionOnWall).toBeCloseTo(0.925);
  });

  it("caps the half-width at 0.45 on short walls", () => {
    const { doc, id } = addWall(createDefaultScene(), { x1: 0, y1: 0, x2: 2, y2: 0 }, counter());
    const r = addOpening(doc, { wallId: id, type: "door", positionOnWall: 0.5, width: 3 }, counter());
    expect(r?.doc.openings.at(-1)?.positionOnWall).toBe(0.5);
    const edge = addOpening(doc, { wallId: id, type: "door", positionOnWall: 0, width: 3 }, counter());
    expect(edge?.doc.openings.at(-1)?.positionOnWall).toBe(0.45);
  });

  it("rejects openings closer than (wA+wB)/2 + 0.25 ft", () => {
    const doc = createDefaultScene(); // door at 0.32 on a 20 ft wall: centre 6.4 ft, width 3
    const near = addOpening(doc, { wallId: "wall-south", type: "door", positionOnWall: 0.32 + 3.2 / 20 }, counter());
    expect(near).toBeNull(); // 3.2 ft apart < 3 + 0.25
    const far = addOpening(doc, { wallId: "wall-south", type: "door", positionOnWall: 0.32 + 3.3 / 20 }, counter());
    expect(far).not.toBeNull();
  });

  it("updates and deletes openings", () => {
    const doc = createDefaultScene();
    expect(updateOpening(doc, "opening-front-door", { width: 4 }).openings[0].width).toBe(4);
    expect(deleteOpening(doc, "opening-front-door").openings).toHaveLength(0);
  });
});

describe("furniture", () => {
  it("scales a manual placement by wall height and the user factor", () => {
    const doc = createDefaultScene();
    const { doc: next, id } = addFurniture(doc, { kind: "bed", x: 4, y: 4, scaleFactor: 0.5 }, counter());
    const bed = next.furniture?.find((f) => f.id === id);
    expect(bed).toMatchObject({ source: "geometry", roomLabel: "Manual placement", roomId: 0, confidence: 1, rotation: 0 });
    expect(bed?.width).toBeCloseTo(2.6);
    expect(bed?.depth).toBeCloseTo(3.4);
    expect(bed?.height).toBeCloseTo(1.2);
    expect(updateFurniture(next, id, { rotation: 1 }).furniture?.[0].rotation).toBe(1);
    expect(deleteFurniture(next, id).furniture).toEqual([]);
  });
});

describe("importPlan", () => {
  const plan = {
    walls: [{ id: "a", x1: 0, y1: 0, x2: 4, y2: 0, thickness: 0.5, height: 8 }],
    openings: [
      { id: "o1", wallId: "a", type: "door" as const, positionOnWall: 0.5, width: 3 },
      { id: "o2", wallId: "ghost", type: "window" as const, positionOnWall: 0.5, width: 3 },
    ],
  };

  it("remaps ids, drops orphan openings, and replaces by default", () => {
    const base = addFurniture(createDefaultScene(), { kind: "bed", x: 1, y: 1, scaleFactor: 1 }, counter()).doc;
    const r = importPlan(base, plan, { name: "Imported" }, counter());
    expect(r.wallCount).toBe(1);
    expect(r.openingCount).toBe(1);
    expect(r.doc.walls[0].id).not.toBe("a");
    expect(r.doc.openings[0].wallId).toBe(r.doc.walls[0].id);
    expect(r.doc.furniture).toEqual([]);
    expect(r.doc.name).toBe("Imported");
  });

  it("appends when replace is false and keeps furniture and name", () => {
    const base = addFurniture(createDefaultScene(), { kind: "bed", x: 1, y: 1, scaleFactor: 1 }, counter()).doc;
    const r = importPlan(base, plan, { replace: false }, counter());
    expect(r.doc.walls).toHaveLength(5);
    expect(r.doc.furniture).toHaveLength(1);
    expect(r.doc.name).toBe("Untitled Floor Plan");
  });
});
