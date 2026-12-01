import { describe, expect, it } from "vitest";
import { createDefaultScene } from "./defaultScene";
import { diffScenes, findLockViolations, isEmptyDiff, lockOutsideRegion } from "./sceneDiff";
import { addWall, deleteWall, updateWall } from "./sceneOps";

const ids = () => "new-wall";

describe("diffScenes", () => {
  it("is empty for identical scenes", () => {
    const scene = createDefaultScene();
    expect(isEmptyDiff(diffScenes(scene, structuredClone(scene)))).toBe(true);
  });

  it("reports added, removed and changed elements by id", () => {
    const scene = createDefaultScene();
    const edited = updateWall(addWall(scene, { x1: 5, y1: 0, x2: 5, y2: 15 }, ids).doc, "wall-north", { thickness: 1 });
    const gone = deleteWall(edited, "wall-west");
    const diff = diffScenes(scene, gone);
    expect(diff.walls).toEqual({ added: ["new-wall"], removed: ["wall-west"], changed: ["wall-north"] });
    expect(diff.openings.removed).toEqual([]);
  });
});

describe("edit locks", () => {
  // Region covers the west end of the 20x15 box; the east wall and the south-wall door are outside/at its edge.
  const region = { minX: -1, minY: -1, maxX: 4, maxY: 16 };

  it("locks walls and openings that do not touch the region", () => {
    const lock = lockOutsideRegion(createDefaultScene(), region);
    expect(lock.wallIds).toEqual(["wall-east"]);
    expect(lock.openingIds).toEqual([]);
  });

  it("passes when only unlocked elements change", () => {
    const scene = createDefaultScene();
    const lock = lockOutsideRegion(scene, region);
    const after = updateWall(scene, "wall-west", { thickness: 0.8 });
    expect(findLockViolations(scene, after, lock)).toEqual([]);
  });

  it("reports changed and removed locked elements", () => {
    const scene = createDefaultScene();
    const lock = lockOutsideRegion(scene, region);
    expect(findLockViolations(scene, updateWall(scene, "wall-east", { x1: 21, x2: 21 }), lock)).toEqual([{ kind: "wall", id: "wall-east", change: "changed" }]);
    expect(findLockViolations(scene, deleteWall(scene, "wall-east"), lock)).toEqual([{ kind: "wall", id: "wall-east", change: "removed" }]);
  });
});
