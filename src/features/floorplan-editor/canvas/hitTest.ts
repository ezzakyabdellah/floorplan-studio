import { distance, distanceToSegment, projectPointOnWall, wallLength } from "../../../domain/floorplan/geometry";
import type { Furniture, Opening, Vec2, Wall } from "../../../domain/floorplan/types";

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
