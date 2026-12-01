import type { FloorPlanDoc, Furniture, Opening, Wall } from "./types";

/** Pure diff and edit-lock helpers: prove an edit (AI or manual) left the protected part of a scene untouched. */

export type ElementDiff = { added: string[]; removed: string[]; changed: string[] };
export type SceneDiff = { walls: ElementDiff; openings: ElementDiff; furniture: ElementDiff };

type Identified = { id: string };

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) if (!sameValue(left[key], right[key])) return false;
  return true;
}

function diffList<T extends Identified>(before: readonly T[], after: readonly T[]): ElementDiff {
  const previous = new Map(before.map((item) => [item.id, item]));
  const next = new Map(after.map((item) => [item.id, item]));
  return {
    added: after.filter((item) => !previous.has(item.id)).map((item) => item.id),
    removed: before.filter((item) => !next.has(item.id)).map((item) => item.id),
    changed: after.filter((item) => previous.has(item.id) && !sameValue(previous.get(item.id), item)).map((item) => item.id),
  };
}

export function diffScenes(before: FloorPlanDoc, after: FloorPlanDoc): SceneDiff {
  return {
    walls: diffList(before.walls, after.walls),
    openings: diffList(before.openings, after.openings),
    furniture: diffList(before.furniture ?? [], after.furniture ?? []),
  };
}

export function isEmptyDiff(diff: SceneDiff): boolean {
  return [diff.walls, diff.openings, diff.furniture].every((part) => part.added.length + part.removed.length + part.changed.length === 0);
}

/** Ids of scene elements that must not change. */
export type SceneLock = { wallIds: string[]; openingIds: string[]; furnitureIds: string[] };

export type Region = { minX: number; minY: number; maxX: number; maxY: number };

const wallTouches = (wall: Wall, region: Region) =>
  Math.max(wall.x1, wall.x2) + wall.thickness / 2 >= region.minX &&
  Math.min(wall.x1, wall.x2) - wall.thickness / 2 <= region.maxX &&
  Math.max(wall.y1, wall.y2) + wall.thickness / 2 >= region.minY &&
  Math.min(wall.y1, wall.y2) - wall.thickness / 2 <= region.maxY;

const furnitureInside = (item: Furniture, region: Region) =>
  item.x >= region.minX && item.x <= region.maxX && item.y >= region.minY && item.y <= region.maxY;

/** Locks everything outside `region`: walls not touching it, their openings, and furniture centred outside it. */
export function lockOutsideRegion(doc: FloorPlanDoc, region: Region): SceneLock {
  const lockedWalls = doc.walls.filter((wall) => !wallTouches(wall, region));
  const lockedWallIds = new Set(lockedWalls.map((wall) => wall.id));
  return {
    wallIds: lockedWalls.map((wall) => wall.id),
    openingIds: doc.openings.filter((opening: Opening) => lockedWallIds.has(opening.wallId)).map((opening) => opening.id),
    furnitureIds: (doc.furniture ?? []).filter((item) => !furnitureInside(item, region)).map((item) => item.id),
  };
}

export type LockViolation = { kind: "wall" | "opening" | "furniture"; id: string; change: "removed" | "changed" };

/** Every locked element that was removed or modified between `before` and `after`. Empty means the lock held. */
export function findLockViolations(before: FloorPlanDoc, after: FloorPlanDoc, lock: SceneLock): LockViolation[] {
  const diff = diffScenes(before, after);
  const violations: LockViolation[] = [];
  const collect = (kind: LockViolation["kind"], part: ElementDiff, locked: string[]) => {
    const set = new Set(locked);
    for (const id of part.removed) if (set.has(id)) violations.push({ kind, id, change: "removed" });
    for (const id of part.changed) if (set.has(id)) violations.push({ kind, id, change: "changed" });
  };
  collect("wall", diff.walls, lock.wallIds);
  collect("opening", diff.openings, lock.openingIds);
  collect("furniture", diff.furniture, lock.furnitureIds);
  return violations;
}

/** Locks the whole structure (every wall and opening); furniture stays editable. */
export function lockStructure(doc: FloorPlanDoc): SceneLock {
  return { wallIds: doc.walls.map((wall) => wall.id), openingIds: doc.openings.map((opening) => opening.id), furnitureIds: [] };
}
