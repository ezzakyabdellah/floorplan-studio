import { z } from "zod";
import { DomainError } from "../shared/errors";
import { pointAtDistance, wallLength } from "../floorplan/geometry";
import type { FloorPlanDoc, FurnitureKind, OpeningType } from "../floorplan/types";
import { furnitureCatalogItem } from "../furniture/catalog";
import { designSpaces, type RoomGuess } from "../furniture/roomInference";

/** Room-level design state. Geometry is in feet; rotation is in degrees (the scene file stores radians). */

export const placedItemSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  category: z.string().min(1),
  x: z.number().finite(),
  y: z.number().finite(),
  rotationDeg: z.number().finite(),
  width: z.number().positive(),
  depth: z.number().positive(),
  mustAppear: z.boolean(),
  styleNotes: z.string(),
  /** Catalog kind when the item came from the scene; lets us map edits back. */
  kind: z.string().optional(),
});
export type PlacedItem = z.infer<typeof placedItemSchema>;

export type RoomWall = { id: string; x1: number; y1: number; x2: number; y2: number; thickness: number; height: number };
export type RoomOpening = {
  id: string;
  type: OpeningType;
  wallId: string;
  /** World-space center on the wall. */
  x: number;
  y: number;
  width: number;
};
export type RoomBoundsFt = { minX: number; minY: number; maxX: number; maxY: number };

export type RoomState = {
  roomId: number;
  name: string;
  bounds: RoomBoundsFt;
  wallHeight: number;
  walls: RoomWall[];
  openings: RoomOpening[];
  items: PlacedItem[];
};

const WALL_TOLERANCE = 0.75;
const OPENING_SLACK = 0.75;

function wallTouchesRoom(w: RoomWall, b: RoomBoundsFt): boolean {
  const tol = WALL_TOLERANCE + w.thickness / 2;
  const minX = Math.min(w.x1, w.x2);
  const maxX = Math.max(w.x1, w.x2);
  const minY = Math.min(w.y1, w.y2);
  const maxY = Math.max(w.y1, w.y2);
  return maxX >= b.minX - tol && minX <= b.maxX + tol && maxY >= b.minY - tol && minY <= b.maxY + tol;
}

const inBounds = (f: { x: number; y: number }, r: RoomBoundsFt) => f.x >= r.minX && f.x <= r.maxX && f.y >= r.minY && f.y <= r.maxY;

/** The detected room containing the item's center (smallest wins when bounds overlap); null if outside all rooms. Zones are not rooms. */
function furnitureRoomId(f: { x: number; y: number }, rooms: RoomGuess[]): number | null {
  let best: RoomGuess | null = null;
  for (const r of rooms) {
    if (r.zone) continue;
    if (f.x < r.minX || f.x > r.maxX || f.y < r.minY || f.y > r.maxY) continue;
    if (!best || (r.maxX - r.minX) * (r.maxY - r.minY) < (best.maxX - best.minX) * (best.maxY - best.minY)) best = r;
  }
  return best ? best.id : null;
}

/** Builds the state for one detected room or user zone (see `designSpaces` for ids). */
export function roomStateFromScene(doc: FloorPlanDoc, roomId: number, rooms?: RoomGuess[]): RoomState {
  const detected = rooms ?? designSpaces(doc.walls, doc.openings, doc.areas);
  const room = detected.find((r) => r.id === roomId);
  if (!room) throw new DomainError("NOT_FOUND", `Room ${roomId} was not found in the floor plan.`);
  const bounds: RoomBoundsFt = { minX: room.minX, minY: room.minY, maxX: room.maxX, maxY: room.maxY };

  const walls = doc.walls.filter((w) => wallTouchesRoom(w, bounds)).map((w) => ({ ...w }));
  const wallIds = new Set(walls.map((w) => w.id));
  const openings: RoomOpening[] = [];
  for (const o of doc.openings) {
    if (!wallIds.has(o.wallId)) continue;
    const wall = doc.walls.find((w) => w.id === o.wallId)!;
    const c = pointAtDistance(wall, o.positionOnWall * wallLength(wall));
    // A long wall can border several rooms: keep only openings that sit on this room's own boundary.
    const slack = wall.thickness / 2 + OPENING_SLACK;
    if (c.x < bounds.minX - slack || c.x > bounds.maxX + slack || c.y < bounds.minY - slack || c.y > bounds.maxY + slack) continue;
    openings.push({ id: o.id, type: o.type, wallId: o.wallId, x: c.x, y: c.y, width: o.width });
  }

  const items: PlacedItem[] = (doc.furniture ?? [])
    // `roomId` is only meaningful for AI-placed items (manual placement stores 0 and never updates it),
    // so membership is decided by where the item's center actually sits.
    .filter((f) => (room.zone ? inBounds(f, bounds) : furnitureRoomId(f, detected) === roomId))
    .map((f) => {
      const cat = furnitureCatalogItem(f.kind as FurnitureKind);
      return {
        id: f.id,
        label: cat.label,
        category: cat.category,
        x: f.x,
        y: f.y,
        rotationDeg: Math.round(((f.rotation * 180) / Math.PI) * 100) / 100,
        width: f.width,
        depth: f.depth,
        mustAppear: true,
        styleNotes: "",
        kind: f.kind,
      };
    });

  return {
    roomId,
    name: room.label,
    bounds,
    wallHeight: Math.max(0, ...walls.map((w) => w.height)) || 8,
    walls,
    openings,
    items,
  };
}

/** Axis-aligned half-extents of an item's footprint at its rotation. */
export function itemExtents(item: Pick<PlacedItem, "width" | "depth" | "rotationDeg">): { hw: number; hd: number } {
  const r = (item.rotationDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  return { hw: (item.width * c + item.depth * s) / 2, hd: (item.width * s + item.depth * c) / 2 };
}
