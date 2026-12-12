import { distance, distanceToSegment, projectPointOnWall, wallLength } from "../../../domain/floorplan/geometry";
import type { Area, Furniture, Opening, Vec2, Wall } from "../../../domain/floorplan/types";

export type WallHandleMode = "start" | "end" | "move";

export function hitTestOpening(point: Vec2, walls: Wall[], openings: Opening[]): Opening | null {
  for (const opening of openings) {
    const wall = walls.find((w) => w.id === opening.wallId);
    if (!wall) continue;
    const length = wallLength(wall);
    if (length <= 0) continue;
    const projection = projectPointOnWall(point, wall);
    const along = Math.abs(projection.t - opening.positionOnWall) * length;
    if (along <= opening.width / 2 + 0.35 && projection.distance <= wall.thickness / 2 + 0.35) return opening;
  }
  return null;
}

/** `scale` is pixels per foot, so a minimum pixel tolerance keeps thin walls clickable when zoomed out. */
export function hitTestWall(point: Vec2, walls: Wall[], scale: number): Wall | null {
  let best: Wall | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const wall of walls) {
    const d = distanceToSegment(point, wall);
    const threshold = Math.max(wall.thickness / 2 + 0.35, 7 / scale);
    if (d <= threshold && d < bestDistance) {
      best = wall;
      bestDistance = d;
    }
  }
  return best;
}

export function hitTestWallHandle(point: Vec2, wall: Wall | undefined, scale: number): WallHandleMode | null {
  if (!wall) return null;
  const radius = 11 / scale;
  if (distance(point, { x: wall.x1, y: wall.y1 }) <= radius) return "start";
  if (distance(point, { x: wall.x2, y: wall.y2 }) <= radius) return "end";
  if (distance(point, { x: (wall.x1 + wall.x2) / 2, y: (wall.y1 + wall.y2) / 2 }) <= radius) return "move";
  return null;
}

/** Topmost (last drawn) furniture whose rotated footprint contains the point. */
export function hitTestFurniture(point: Vec2, furniture: Furniture[]): Furniture | null {
  for (let i = furniture.length - 1; i >= 0; i -= 1) {
    const item = furniture[i];
    const dx = point.x - item.x;
    const dy = point.y - item.y;
    const cos = Math.cos(item.rotation);
    const sin = Math.sin(item.rotation);
    const localX = dx * cos + dy * sin;
    const localY = -dx * sin + dy * cos;
    if (Math.abs(localX) <= item.width / 2 + 0.1 && Math.abs(localY) <= item.depth / 2 + 0.1) return item;
  }
  return null;
}

export const MIN_FURNITURE_SIZE = 0.5;
/** Distance in screen px from the item's top edge to its rotation handle. */
export const ROTATE_HANDLE_OFFSET_PX = 26;

export function hitTestFurnitureRotate(point: Vec2, item: Furniture | undefined, scale: number): boolean {
  if (!item) return false;
  const r = item.depth / 2 + ROTATE_HANDLE_OFFSET_PX / scale;
  const hx = item.x + Math.sin(item.rotation) * r;
  const hy = item.y - Math.cos(item.rotation) * r;
  return Math.hypot(point.x - hx, point.y - hy) <= 10 / scale;
}

/** Rotation (radians) that points the item's top edge at the pointer; `snap` rounds to 15°. */
export function rotationToward(center: Vec2, point: Vec2, snap: boolean): number {
  let a = Math.atan2(point.x - center.x, -(point.y - center.y));
  if (snap) {
    const step = Math.PI / 12;
    a = Math.round(a / step) * step;
  }
  return a;
}

/** Which corner (as local ±1 signs) of the selected furniture is under the point, if any. `scale` is px per foot. */
export function hitTestFurnitureCorner(point: Vec2, item: Furniture | undefined, scale: number): { sx: 1 | -1; sy: 1 | -1 } | null {
  if (!item) return null;
  const dx = point.x - item.x;
  const dy = point.y - item.y;
  const cos = Math.cos(item.rotation);
  const sin = Math.sin(item.rotation);
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const radius = 10 / scale;
  for (const sx of [-1, 1] as const) {
    for (const sy of [-1, 1] as const) {
      if (Math.hypot(lx - (sx * item.width) / 2, ly - (sy * item.depth) / 2) <= radius) return { sx, sy };
    }
  }
  return null;
}

/** Resize from a corner while the opposite corner stays fixed (rotation-aware). `start` is the item when the drag began. */
export function resizeFurnitureFromCorner(
  start: Pick<Furniture, "x" | "y" | "width" | "depth" | "rotation">,
  corner: { sx: 1 | -1; sy: 1 | -1 },
  point: Vec2,
  keepRatio: boolean,
): Pick<Furniture, "x" | "y" | "width" | "depth"> {
  const cos = Math.cos(start.rotation);
  const sin = Math.sin(start.rotation);
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const ox = (-corner.sx * start.width) / 2;
  const oy = (-corner.sy * start.depth) / 2;
  let width = Math.max(MIN_FURNITURE_SIZE, (lx - ox) * corner.sx);
  let depth = Math.max(MIN_FURNITURE_SIZE, (ly - oy) * corner.sy);
  if (keepRatio) {
    const k = Math.max(width / start.width, depth / start.depth);
    width = Math.max(MIN_FURNITURE_SIZE, start.width * k);
    depth = Math.max(MIN_FURNITURE_SIZE, start.depth * k);
  }
  const cx = ox + (corner.sx * width) / 2;
  const cy = oy + (corner.sy * depth) / 2;
  return { width, depth, x: start.x + cx * cos - cy * sin, y: start.y + cx * sin + cy * cos };
}

/** The wall a door/window tool would land on. */
export function nearestWall(point: Vec2, walls: Wall[]): Wall | null {
  let best: Wall | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const wall of walls) {
    const d = distanceToSegment(point, wall);
    if (d <= wall.thickness / 2 + 0.9 && d < bestDistance) {
      best = wall;
      bestDistance = d;
    }
  }
  return best;
}

/** Approximate on-screen width of an area name pill (monospace 10px). */
export const areaPillWidth = (name: string) => name.length * 6.1 + 14;

/**
 * Finds the area under a world point: room-name pills first (they sit on top), then the smallest zone
 * containing the point. `scale` is pixels per foot.
 */
export function hitTestArea(point: Vec2, areas: Area[], scale: number): Area | null {
  for (const a of areas) {
    if (a.type !== "room") continue;
    if (Math.abs(point.x - a.x) * scale <= areaPillWidth(a.name) / 2 && Math.abs(point.y - a.y) * scale <= 11) return a;
  }
  let best: Area | null = null;
  let bestSize = Infinity;
  for (const a of areas) {
    if (a.type !== "zone") continue;
    if (point.x < a.minX || point.x > a.maxX || point.y < a.minY || point.y > a.maxY) continue;
    const size = (a.maxX - a.minX) * (a.maxY - a.minY);
    if (size < bestSize) {
      best = a;
      bestSize = size;
    }
  }
  return best;
}
