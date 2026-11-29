import { distance, snapPoint } from "../../../domain/floorplan/geometry";
import type { Vec2, Wall } from "../../../domain/floorplan/types";

export const MIN_WALL_LENGTH = 0.5;
export const GRID_SNAP = 0.5;

/** Wall drawing: the first click sets the start; the second commits unless the segment is shorter than 0.5 ft. */
export function wallDrawClick(
  draft: Vec2 | null,
  clicked: Vec2,
  walls: Wall[],
): { draft: Vec2 | null; commit: { x1: number; y1: number; x2: number; y2: number } | null } {
  const snapped = snapPoint(clicked, walls);
  if (!draft) return { draft: snapped, commit: null };
  const long = distance(draft, snapped) >= MIN_WALL_LENGTH;
  return { draft: null, commit: long ? { x1: draft.x, y1: draft.y, x2: snapped.x, y2: snapped.y } : null };
}

/** Moving a whole wall snaps the translation (not the endpoints) to the grid. */
export function snapWallTranslation(delta: Vec2): Vec2 {
  return { x: Math.round(delta.x / GRID_SNAP) * GRID_SNAP, y: Math.round(delta.y / GRID_SNAP) * GRID_SNAP };
}

/** Endpoint drags snap like drawing does, ignore the dragged wall, and refuse to collapse the wall. */
export function dragWallEndpoint(point: Vec2, wall: Wall, which: "start" | "end", others: Wall[]): Partial<Wall> | null {
  const snapped = snapPoint(point, others);
  const fixed = which === "start" ? { x: wall.x2, y: wall.y2 } : { x: wall.x1, y: wall.y1 };
  if (distance(snapped, fixed) < MIN_WALL_LENGTH) return null;
  return which === "start" ? { x1: snapped.x, y1: snapped.y } : { x2: snapped.x, y2: snapped.y };
}

type TargetLike = { tagName?: string; isContentEditable?: boolean } | null;

/** Shortcuts are ignored while focus is in a form control. */
export function isTypingTarget(target: TargetLike): boolean {
  if (!target) return false;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName ?? "") || Boolean(target.isContentEditable);
}

export type KeyAction = "cancel-draft" | "delete" | "undo" | "redo" | "pan-start" | null;

export function keyAction(e: { key: string; code: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }, typing: boolean): KeyAction {
  if (typing) return null;
  if (e.code === "Space") return "pan-start";
  if (e.key === "Escape") return "cancel-draft";
  if (e.key === "Delete" || e.key === "Backspace") return "delete";
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") return e.shiftKey ? "redo" : "undo";
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") return "redo";
  return null;
}
