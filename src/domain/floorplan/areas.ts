import { detectRooms, roomIdAtPoint } from "../furniture/roomInference";
import type { IdGenerator } from "../shared/ids";
import type { Area, FloorPlanDoc, Vec2 } from "./types";

export const MAX_AREA_NAME_LENGTH = 40;
export const MIN_ZONE_SIZE_FT = 1;

/** Trims, collapses whitespace and caps the length. Empty means "no name". */
export function normalizeAreaName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_AREA_NAME_LENGTH);
}

const areasOf = (doc: FloorPlanDoc): Area[] => doc.areas ?? [];

/**
 * Names the room containing `point`, replacing any earlier name for that room. An empty name clears it (the
 * room falls back to its guessed label). Returns `doc` unchanged when the point is not inside a detected room.
 */
export function setRoomName(doc: FloorPlanDoc, point: Vec2, rawName: string, newId: IdGenerator): FloorPlanDoc {
  const { grid } = detectRooms(doc.walls, doc.openings);
  if (!grid) return doc;
  const target = roomIdAtPoint(grid, point.x, point.y);
  if (target < 0) return doc;

  const kept = areasOf(doc).filter((a) => !(a.type === "room" && roomIdAtPoint(grid, a.x, a.y) === target));
  const name = normalizeAreaName(rawName);
  const next = name ? [...kept, { id: newId(), type: "room" as const, name, x: point.x, y: point.y }] : kept;
  return { ...doc, areas: next };
}

/** Adds a named rectangle between two corners (any order). Ignored when empty-named or smaller than 1 ft a side. */
export function addZone(doc: FloorPlanDoc, a: Vec2, b: Vec2, rawName: string, newId: IdGenerator): { doc: FloorPlanDoc; id: string | null } {
  const name = normalizeAreaName(rawName);
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  if (!name || maxX - minX < MIN_ZONE_SIZE_FT || maxY - minY < MIN_ZONE_SIZE_FT) return { doc, id: null };
  const id = newId();
  return { doc: { ...doc, areas: [...areasOf(doc), { id, type: "zone", name, minX, minY, maxX, maxY }] }, id };
}

/** Renames an area; a blank name is ignored (use `deleteArea` to remove it). */
export function renameArea(doc: FloorPlanDoc, id: string, rawName: string): FloorPlanDoc {
  const name = normalizeAreaName(rawName);
  if (!name) return doc;
  return { ...doc, areas: areasOf(doc).map((a) => (a.id === id ? { ...a, name } : a)) };
}

export function deleteArea(doc: FloorPlanDoc, id: string): FloorPlanDoc {
  return { ...doc, areas: areasOf(doc).filter((a) => a.id !== id) };
}
