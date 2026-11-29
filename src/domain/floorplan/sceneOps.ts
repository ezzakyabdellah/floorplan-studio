import { furnitureCatalogItem } from "../furniture/catalog";
import type { IdGenerator } from "../shared/ids";
import { getFurnitureScaleFromWalls } from "./furnitureScale";
import { wallLength } from "./geometry";
import {
  DEFAULTS,
  type FloorPlanDoc,
  type Furniture,
  type FurnitureKind,
  type Opening,
  type OpeningType,
  type Wall,
} from "./types";

/** Pure scene operations. Each returns a new document; ids come from the injected generator. */

export type WallInput = { x1: number; y1: number; x2: number; y2: number; thickness?: number; height?: number };

export function addWall(doc: FloorPlanDoc, input: WallInput, ids: IdGenerator): { doc: FloorPlanDoc; id: string } {
  const id = ids();
  const wall: Wall = {
    id,
    x1: input.x1,
    y1: input.y1,
    x2: input.x2,
    y2: input.y2,
    thickness: input.thickness ?? DEFAULTS.wallThickness,
    height: input.height ?? DEFAULTS.wallHeight,
  };
  return { doc: { ...doc, walls: [...doc.walls, wall] }, id };
}

export function updateWall(doc: FloorPlanDoc, id: string, patch: Partial<Omit<Wall, "id">>): FloorPlanDoc {
  return { ...doc, walls: doc.walls.map((w) => (w.id === id ? { ...w, ...patch } : w)) };
}

/** Removes the wall and cascades its openings. */
export function deleteWall(doc: FloorPlanDoc, id: string): FloorPlanDoc {
  return {
    ...doc,
    walls: doc.walls.filter((w) => w.id !== id),
    openings: doc.openings.filter((o) => o.wallId !== id),
  };
}

export type OpeningInput = { wallId: string; type: OpeningType; positionOnWall: number; width?: number };

/**
 * Returns null when the wall is missing/zero-length or the opening would crowd a neighbour
 * (centre distance < (wA+wB)/2 + 0.25 ft). The position is clamped so the opening stays on the wall.
 */
export function addOpening(
  doc: FloorPlanDoc,
  input: OpeningInput,
  ids: IdGenerator,
): { doc: FloorPlanDoc; id: string } | null {
  const wall = doc.walls.find((w) => w.id === input.wallId);
  if (!wall) return null;
  const length = wallLength(wall);
  if (length <= 0) return null;

  const width = input.width ?? (input.type === "door" ? DEFAULTS.doorWidth : DEFAULTS.windowWidth);
  const half = Math.min(0.45, width / length / 2);
  const position = Math.max(half, Math.min(1 - half, input.positionOnWall));

  const crowded = doc.openings
    .filter((o) => o.wallId === input.wallId)
    .some((o) => Math.abs(o.positionOnWall - position) * length < (o.width + width) / 2 + 0.25);
  if (crowded) return null;

  const id = ids();
  const opening: Opening = { id, wallId: input.wallId, type: input.type, positionOnWall: position, width };
  return { doc: { ...doc, openings: [...doc.openings, opening] }, id };
}

export function updateOpening(doc: FloorPlanDoc, id: string, patch: Partial<Omit<Opening, "id">>): FloorPlanDoc {
  return { ...doc, openings: doc.openings.map((o) => (o.id === id ? { ...o, ...patch } : o)) };
}

export function deleteOpening(doc: FloorPlanDoc, id: string): FloorPlanDoc {
  return { ...doc, openings: doc.openings.filter((o) => o.id !== id) };
}

export type FurnitureInput = { kind: FurnitureKind; x: number; y: number; scaleFactor: number };

/** Manual placement: catalog size × wall-height scale × user scale factor. */
export function addFurniture(doc: FloorPlanDoc, input: FurnitureInput, ids: IdGenerator): { doc: FloorPlanDoc; id: string } {
  const catalog = furnitureCatalogItem(input.kind);
  const scale = getFurnitureScaleFromWalls(doc.walls) * input.scaleFactor;
  const id = ids();
  const item: Furniture = {
    id,
    roomId: 0,
    kind: input.kind,
    source: "geometry",
    roomLabel: "Manual placement",
    x: input.x,
    y: input.y,
    width: catalog.width * scale,
    depth: catalog.depth * scale,
    height: catalog.height * scale,
    rotation: 0,
    confidence: 1,
  };
  return { doc: { ...doc, furniture: [...(doc.furniture ?? []), item] }, id };
}

export function updateFurniture(doc: FloorPlanDoc, id: string, patch: Partial<Omit<Furniture, "id">>): FloorPlanDoc {
  return { ...doc, furniture: (doc.furniture ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f)) };
}

export function deleteFurniture(doc: FloorPlanDoc, id: string): FloorPlanDoc {
  return { ...doc, furniture: (doc.furniture ?? []).filter((f) => f.id !== id) };
}

export type ImportOptions = { replace?: boolean; name?: string };

/** Remaps every wall/opening id, drops openings whose wall is unknown. Replace (default) clears furniture. */
export function importPlan(
  doc: FloorPlanDoc,
  plan: { walls: Wall[]; openings: Opening[] },
  options: ImportOptions,
  ids: IdGenerator,
): { doc: FloorPlanDoc; wallCount: number; openingCount: number } {
  const replace = options.replace ?? true;
  const wallIds = new Map<string, string>();
  const walls = plan.walls.map((w) => {
    const id = ids();
    wallIds.set(w.id, id);
    return { ...w, id };
  });
  const openings: Opening[] = [];
  for (const o of plan.openings) {
    const wallId = wallIds.get(o.wallId);
    if (wallId) openings.push({ ...o, id: ids(), wallId });
  }
  return {
    doc: {
      ...doc,
      name: options.name ?? doc.name,
      walls: replace ? walls : [...doc.walls, ...walls],
      openings: replace ? openings : [...doc.openings, ...openings],
      furniture: replace ? [] : (doc.furniture ?? []),
    },
    wallCount: walls.length,
    openingCount: openings.length,
  };
}
