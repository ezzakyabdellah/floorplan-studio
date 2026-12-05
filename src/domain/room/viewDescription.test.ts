import { describe, expect, it } from "vitest";
import { createDefaultScene } from "../floorplan/defaultScene";
import type { FloorPlanDoc, Wall } from "../floorplan/types";
import { inferFurnitureRooms } from "../furniture/roomInference";
import { buildImagePrompt, buildPlainPrompt } from "./imagePrompt";
import { roomStateFromScene, type RoomState } from "./roomState";
import { describeView } from "./viewDescription";
import type { CameraStop } from "./walkthrough";

/** 17.5 x 7.6 ft room: a window on the north wall near the west end, a door on the west wall, a bed against the east. */
function room(): RoomState {
  const t = 0.5;
  const wall = (id: string, x1: number, y1: number, x2: number, y2: number): Wall => ({ id, x1, y1, x2, y2, thickness: t, height: 8 });
  return {
    roomId: 0,
    name: "Bedroom 1",
    bounds: { minX: 3.7, minY: 0, maxX: 21.2, maxY: 7.6 },
    wallHeight: 8,
    walls: [wall("n", 3.7, 0, 21.2, 0), wall("e", 21.2, 0, 21.2, 7.6), wall("s", 21.2, 7.6, 3.7, 7.6), wall("w", 3.7, 7.6, 3.7, 0)],
    openings: [
      { id: "win-n", type: "window", wallId: "n", x: 17, y: 0, width: 4 },
      { id: "win-e", type: "window", wallId: "e", x: 21.2, y: 3.8, width: 4 },
      { id: "door-w", type: "door", wallId: "w", x: 3.7, y: 4, width: 3 },
    ],
    items: [
      { id: "bed-1", label: "Bed", category: "Bedroom", x: 17.5, y: 3.8, rotationDeg: 0, width: 6, depth: 6.5, mustAppear: true, styleNotes: "" },
      { id: "ns-1", label: "Nightstand", category: "Bedroom", x: 13, y: 1.2, rotationDeg: 0, width: 1.8, depth: 1.4, mustAppear: true, styleNotes: "" },
    ],
  };
}

// Standing near the west door, looking east down the room.
const stop: CameraStop = { id: "entrance", position: { x: 4.8, y: 3.8, z: 5 }, target: { x: 18, y: 3.8, z: 3 }, framing: "", fovDeg: 70 };

describe("describeView", () => {
  it("places openings and furniture relative to the camera", () => {
    const v = describeView(room(), stop);
    expect(v.room).toContain("long, narrow");
    expect(v.openings.join(" ")).toContain("On the far wall, in the center of the frame: a standard window.");
    expect(v.openings.join(" ")).toContain("On the left wall"); // the north window is on the left of the viewer
    // The bed spans the room's depth and touches the east wall: the far wall is named first.
    expect(v.items.join(" ")).toMatch(/bed .*pushed against the far wall and the left wall/i);
    expect(v.visibleWindows).toBe(2);
  });

  it("leaves out what is behind the camera or outside the frame", () => {
    const v = describeView(room(), stop);
    expect(v.openings.join(" ")).not.toContain("door"); // the door is behind the camera
    const turned = describeView(room(), { ...stop, target: { x: 4.8, y: 7.6, z: 3 } }); // looking south
    expect(turned.items).toHaveLength(0);
  });

  it("mirrors left and right when the camera turns around", () => {
    const back: CameraStop = { ...stop, position: { x: 20, y: 3.8, z: 5 }, target: { x: 5, y: 3.8, z: 3 } };
    const forward = describeView(room(), stop).items.join(" ");
    const reverse = describeView(room(), back).items.join(" ");
    // The nightstand is against the north wall: on the viewer's left looking east, on the right looking west.
    expect(forward).toMatch(/nightstand .*against the left wall/);
    expect(reverse).toMatch(/nightstand .*against the right wall/);
  });
});

describe("plain prompt for text-only models", () => {
  const prompt = buildPlainPrompt(room(), "modern", stop);

  it("has no coordinates, ids or decimals that image models draw as text", () => {
    expect(prompt).not.toMatch(/\d+\.\d/);
    expect(prompt).not.toMatch(/\(\s*\d/);
    expect(prompt).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    expect(prompt).not.toContain("win-n");
    expect(prompt).not.toContain("attached");
  });

  it("carries the room proportions, openings and furniture in plain words", () => {
    expect(prompt).toContain("long, narrow room");
    expect(prompt).toContain("Openings in view (exactly these and no others)");
    expect(prompt).toContain("Furniture in view");
    expect(prompt).toContain("No people. No text, numbers, labels or watermarks");
  });

  it("is chosen only without a reference image", () => {
    expect(buildImagePrompt(room(), "modern", stop, { hasReference: false })).toBe(prompt);
    const withRef = buildImagePrompt(room(), "modern", stop, { hasReference: true });
    expect(withRef).toContain("FIXED_OPENINGS");
    expect(withRef).toContain("WHAT THE CAMERA SEES");
  });
});

describe("roomStateFromScene opening filter", () => {
  it("drops openings that belong to a neighbouring room on a shared long wall", () => {
    const doc: FloorPlanDoc = createDefaultScene();
    // A partition at x=10 splits the 20 ft room in two; the north wall now borders both halves.
    doc.walls.push({ id: "wall-mid", x1: 10, y1: 0, x2: 10, y2: 15, thickness: 0.5, height: 8 });
    doc.openings.push({ id: "win-left", wallId: "wall-north", type: "window", positionOnWall: 0.2, width: 4 }); // x = 4
    doc.openings.push({ id: "win-right", wallId: "wall-north", type: "window", positionOnWall: 0.85, width: 4 }); // x = 17
    const rooms = inferFurnitureRooms(doc.walls, doc.openings).rooms;
    const left = rooms.reduce((a, b) => (a.minX < b.minX ? a : b));
    const state = roomStateFromScene(doc, left.id, rooms);
    const ids = state.openings.map((o) => o.id);
    expect(ids).toContain("win-left");
    expect(ids).not.toContain("win-right");
  });
});
