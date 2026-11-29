import { describe, expect, it } from "vitest";
import { createDefaultScene } from "../../../domain/floorplan/defaultScene";
import type { Furniture, Wall } from "../../../domain/floorplan/types";
import { hitTestFurniture, hitTestOpening, hitTestWall, hitTestWallHandle, nearestWall } from "./hitTest";
import { dragWallEndpoint, isTypingTarget, keyAction, snapWallTranslation, wallDrawClick } from "./interaction";
import { clampScale, fitView, MAX_SCALE, MIN_SCALE, pan, screenToWorld, zoomAt } from "./viewport";

const scene = createDefaultScene();

describe("viewport", () => {
  it("fits the plan centred with padding", () => {
    const v = fitView(scene.walls, { width: 1000, height: 800 })!;
    expect(v.scale).toBeCloseTo(Math.min((1000 - 168) / 20, (800 - 168) / 15));
    expect(10 * v.scale + v.tx).toBeCloseTo(500); // plan centre x lands mid-screen
    expect(7.5 * v.scale + v.ty).toBeCloseTo(400);
    expect(fitView(scene.walls, { width: 0, height: 0 })).toBeNull();
  });

  it("zooms around the cursor and clamps the scale", () => {
    const v = { scale: 20, tx: 10, ty: 20 };
    const before = screenToWorld(v, 300, 200);
    const z = zoomAt(v, 2, 300, 200);
    expect(z.scale).toBe(40);
    expect(screenToWorld(z, 300, 200).x).toBeCloseTo(before.x);
    expect(screenToWorld(z, 300, 200).y).toBeCloseTo(before.y);
    expect(zoomAt(v, 1000, 0, 0).scale).toBe(MAX_SCALE);
    expect(clampScale(0.1)).toBe(MIN_SCALE);
    expect(pan(v, 5, -5)).toEqual({ scale: 20, tx: 15, ty: 15 });
  });
});

describe("hit testing", () => {
  it("finds the opening, the wall, and prefers openings over walls via ordering of calls", () => {
    // front door: wall-south, centre at 0.32 * 20 = 6.4 ft from (20, 15) heading to (0, 15) => x = 13.6
    expect(hitTestOpening({ x: 13.6, y: 15 }, scene.walls, scene.openings)?.id).toBe("opening-front-door");
    expect(hitTestOpening({ x: 5, y: 15 }, scene.walls, scene.openings)).toBeNull();
    expect(hitTestWall({ x: 5, y: 0.1 }, scene.walls, 20)?.id).toBe("wall-north");
    expect(hitTestWall({ x: 10, y: 7 }, scene.walls, 20)).toBeNull();
  });

  it("uses a minimum pixel tolerance when zoomed out", () => {
    const thin: Wall = { id: "t", x1: 0, y1: 0, x2: 10, y2: 0, thickness: 0.05, height: 8 };
    expect(hitTestWall({ x: 5, y: 3 }, [thin], 20)).toBeNull();
    expect(hitTestWall({ x: 5, y: 3 }, [thin], 2)).not.toBeNull(); // 7px / 2 = 3.5 ft tolerance
  });

  it("only exposes handles of the given wall", () => {
    const w = scene.walls[0];
    expect(hitTestWallHandle({ x: 0, y: 0 }, w, 20)).toBe("start");
    expect(hitTestWallHandle({ x: 20, y: 0 }, w, 20)).toBe("end");
    expect(hitTestWallHandle({ x: 10, y: 0.1 }, w, 20)).toBe("move");
    expect(hitTestWallHandle({ x: 5, y: 5 }, w, 20)).toBeNull();
    expect(hitTestWallHandle({ x: 0, y: 0 }, undefined, 20)).toBeNull();
  });

  it("hits rotated furniture in its own frame and picks the topmost", () => {
    const base: Furniture = { id: "a", roomId: 0, kind: "bed", source: "geometry", roomLabel: "", x: 5, y: 5, width: 4, depth: 1, height: 1, rotation: 0, confidence: 1 };
    const rotated = { ...base, id: "b", rotation: Math.PI / 2, x: 10, y: 5 };
    expect(hitTestFurniture({ x: 6.5, y: 5 }, [base])?.id).toBe("a");
    expect(hitTestFurniture({ x: 10, y: 6.5 }, [rotated])?.id).toBe("b"); // long axis now vertical
    expect(hitTestFurniture({ x: 11.5, y: 5 }, [rotated])).toBeNull();
    expect(hitTestFurniture({ x: 5, y: 5 }, [base, { ...base, id: "top" }])?.id).toBe("top");
  });

  it("nearestWall requires proximity", () => {
    expect(nearestWall({ x: 10, y: 0.5 }, scene.walls)?.id).toBe("wall-north");
    expect(nearestWall({ x: 10, y: 7 }, scene.walls)).toBeNull();
  });
});

describe("wall drawing", () => {
  it("first click starts, second commits, short segments are ignored", () => {
    const first = wallDrawClick(null, { x: 2.2, y: 2.3 }, []);
    expect(first).toEqual({ draft: { x: 2, y: 2.5 }, commit: null });
    const done = wallDrawClick(first.draft, { x: 8.1, y: 2.4 }, []);
    expect(done.commit).toEqual({ x1: 2, y1: 2.5, x2: 8, y2: 2.5 });
    expect(done.draft).toBeNull();
    const tiny = wallDrawClick(first.draft, { x: 2.1, y: 2.6 }, []);
    expect(tiny).toEqual({ draft: null, commit: null });
  });

  it("snaps to a nearby endpoint before the grid", () => {
    const r = wallDrawClick(null, { x: 19.6, y: 0.3 }, scene.walls); // within 0.8 ft of (20, 0)
    expect(r.draft).toEqual({ x: 20, y: 0 });
  });

  it("translation snaps to the 0.5 ft grid", () => {
    expect(snapWallTranslation({ x: 0.74, y: -0.76 })).toEqual({ x: 0.5, y: -1 });
  });

  it("endpoint drags refuse to collapse the wall and ignore the dragged wall when snapping", () => {
    const w = scene.walls[0]; // (0,0) -> (20,0)
    expect(dragWallEndpoint({ x: 19.8, y: 0.1 }, w, "start", [])).toBeNull();
    expect(dragWallEndpoint({ x: 5.2, y: 0.1 }, w, "start", [])).toEqual({ x1: 5, y1: 0 });
    expect(dragWallEndpoint({ x: 15, y: 5 }, w, "end", [])).toEqual({ x2: 15, y2: 5 });
  });
});

describe("keyboard", () => {
  it("ignores shortcuts while typing in form controls", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) expect(isTypingTarget({ tagName })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "CANVAS" })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
    expect(keyAction({ key: "Delete", code: "Delete" }, true)).toBeNull();
  });

  it("maps keys to actions", () => {
    expect(keyAction({ key: "Escape", code: "Escape" }, false)).toBe("cancel-draft");
    expect(keyAction({ key: "Delete", code: "Delete" }, false)).toBe("delete");
    expect(keyAction({ key: "Backspace", code: "Backspace" }, false)).toBe("delete");
    expect(keyAction({ key: " ", code: "Space" }, false)).toBe("pan-start");
    expect(keyAction({ key: "z", code: "KeyZ", ctrlKey: true }, false)).toBe("undo");
    expect(keyAction({ key: "Z", code: "KeyZ", ctrlKey: true, shiftKey: true }, false)).toBe("redo");
    expect(keyAction({ key: "y", code: "KeyY", metaKey: true }, false)).toBe("redo");
    expect(keyAction({ key: "a", code: "KeyA" }, false)).toBeNull();
  });
});
