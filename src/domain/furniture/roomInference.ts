import { distanceToSegment, getSceneBounds, pointAtDistance } from "../floorplan/geometry";
import type { Area, Opening, Wall } from "../floorplan/types";

export type RoomGuess = {
  id: number;
  label: string;
  kind: "bedroom" | "living" | "office" | "dining" | "circulation";
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  centerX: number;
  centerY: number;
  area: number;
  confidence: number;
  doorCount: number;
  /** True when the user named this room (so it is never treated as a hallway). */
  named?: boolean;
  /** True for a user-drawn zone presented as a room (Room Design only; never produced by `inferFurnitureRooms`). */
  zone?: boolean;
};

/** Zone pseudo-rooms get ids from here up, well clear of detected-room ids (which are 0..n-1). */
export const ZONE_ROOM_ID_BASE = 10000;

export type RoomBounds = Pick<RoomGuess, "minX" | "minY" | "maxX" | "maxY">;

export type FloorGrid = {
  originX: number;
  originY: number;
  cellSize: number;
  columns: number;
  rows: number;
  roomAt: Int32Array;
};

export type DetectedRoom = RoomGuess & { cellCount: number };

export type DoorTarget = { x: number; y: number; width: number };

export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export function pointToRectDistance(
  x: number,
  y: number,
  rect: RoomBounds,
) {
  const dx = Math.max(rect.minX - x, 0, x - rect.maxX);
  const dy = Math.max(rect.minY - y, 0, y - rect.maxY);
  return Math.hypot(dx, dy);
}

export function getDoorTargets(walls: Wall[], openings: Opening[]): DoorTarget[] {
  return openings
    .filter((opening) => opening.type === "door")
    .flatMap((opening) => {
      const wall = walls.find((candidate) => candidate.id === opening.wallId);
      return wall
        ? [
            {
              ...pointAtDistance(
                wall,
                opening.positionOnWall * Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1),
              ),
              width: opening.width,
            },
          ]
        : [];
    });
}

export function rasterizeRooms(walls: Wall[], openings: Opening[]) {
  const bounds = getSceneBounds(walls);
  const cellSize = clamp(Math.max(bounds.width, bounds.height) / 280, 0.18, 0.5);
  const padding = Math.max(2, cellSize * 5);
  const originX = bounds.minX - padding;
  const originY = bounds.minY - padding;
  const columns = Math.ceil((bounds.width + padding * 2) / cellSize);
  const rows = Math.ceil((bounds.height + padding * 2) / cellSize);
  const size = columns * rows;
  const blocked = new Uint8Array(size);
  const visited = new Uint8Array(size);
  const roomAt = new Int32Array(size);
  roomAt.fill(-1);
  /** 1 for open cells connected to the grid border (outside the building). */
  const exterior = new Uint8Array(size);

  for (const wall of walls) {
    const radius = Math.max(0.06, wall.thickness / 2 + cellSize * 0.62);
    const minX = Math.min(wall.x1, wall.x2) - radius;
    const maxX = Math.max(wall.x1, wall.x2) + radius;
    const minY = Math.min(wall.y1, wall.y2) - radius;
    const maxY = Math.max(wall.y1, wall.y2) + radius;
    const startX = clamp(Math.floor((minX - originX) / cellSize), 0, columns - 1);
    const endX = clamp(Math.ceil((maxX - originX) / cellSize), 0, columns - 1);
    const startY = clamp(Math.floor((minY - originY) / cellSize), 0, rows - 1);
    const endY = clamp(Math.ceil((maxY - originY) / cellSize), 0, rows - 1);

    for (let y = startY; y <= endY; y += 1) {
      for (let x = startX; x <= endX; x += 1) {
        const center = {
          x: originX + (x + 0.5) * cellSize,
          y: originY + (y + 0.5) * cellSize,
        };
        if (distanceToSegment(center, wall) <= radius) {
          blocked[y * columns + x] = 1;
        }
      }
    }
  }

  const doorPoints = getDoorTargets(walls, openings);

  const minimumArea = Math.max(12, bounds.width * bounds.height * 0.0035);
  const queue = new Int32Array(size);
  const rooms: DetectedRoom[] = [];

  for (let seed = 0; seed < size; seed += 1) {
    if (blocked[seed] || visited[seed]) continue;

    let head = 0;
    let tail = 0;
    let minCellX = columns;
    let maxCellX = -1;
    let minCellY = rows;
    let maxCellY = -1;
    let touchesGridEdge = false;
    queue[tail] = seed;
    tail += 1;
    visited[seed] = 1;

    while (head < tail) {
      const index = queue[head];
      head += 1;
      const x = index % columns;
      const y = Math.floor(index / columns);
      minCellX = Math.min(minCellX, x);
      maxCellX = Math.max(maxCellX, x);
      minCellY = Math.min(minCellY, y);
      maxCellY = Math.max(maxCellY, y);
      if (x === 0 || y === 0 || x === columns - 1 || y === rows - 1) {
        touchesGridEdge = true;
      }

      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= columns || ny >= rows) continue;
        const next = ny * columns + nx;
        if (blocked[next] || visited[next]) continue;
        visited[next] = 1;
        queue[tail] = next;
        tail += 1;
      }
    }

    if (touchesGridEdge) {
      for (let index = 0; index < tail; index += 1) exterior[queue[index]] = 1;
    }

    const area = tail * cellSize * cellSize;
    if (touchesGridEdge || area < minimumArea) continue;

    const minX = originX + minCellX * cellSize;
    const maxX = originX + (maxCellX + 1) * cellSize;
    const minY = originY + minCellY * cellSize;
    const maxY = originY + (maxCellY + 1) * cellSize;
    const width = maxX - minX;
    const height = maxY - minY;
    if (width < 1.2 || height < 1.2) continue;
    if (area / Math.max(0.01, width * height) < 0.28) continue;

    const roomId = rooms.length;
    for (let index = 0; index < tail; index += 1) {
      roomAt[queue[index]] = roomId;
    }

    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const doorCount = doorPoints.filter(
      (point) => pointToRectDistance(point.x, point.y, { minX, minY, maxX, maxY }) <= 3.5,
    ).length;

    rooms.push({
      id: roomId,
      label: "Room",
      kind: "office",
      minX,
      minY,
      maxX,
      maxY,
      centerX,
      centerY,
      area,
      confidence: 0.55,
      doorCount,
      cellCount: tail,
    });
  }

  return {
    bounds,
    grid: { originX, originY, cellSize, columns, rows, roomAt } satisfies FloorGrid,
    exterior,
    rooms,
  };
}

export function classifyRooms(rooms: DetectedRoom[], scene: ReturnType<typeof getSceneBounds>) {
  const largestArea = Math.max(1, ...rooms.map((room) => room.area));
  const labelCounts = new Map<RoomGuess["kind"], number>();

  return rooms.map((room) => {
    const centerXRatio = (room.centerX - scene.minX) / scene.width;
    const centerYRatio = (room.centerY - scene.minY) / scene.height;
    const roomWidth = room.maxX - room.minX;
    const roomDepth = room.maxY - room.minY;
    const aspect = Math.max(roomWidth, roomDepth) / Math.max(0.01, Math.min(roomWidth, roomDepth));

    let kind: RoomGuess["kind"];
    let confidence: number;
    if (room.doorCount >= 3 || aspect >= 2.8) {
      kind = "circulation";
      confidence = 0.82;
    } else if (centerYRatio < 0.46) {
      kind = "bedroom";
      confidence = 0.8;
    } else if (centerXRatio > 0.56 && room.area >= largestArea * 0.45) {
      kind = "living";
      confidence = 0.76;
    } else if (centerXRatio < 0.5 && centerYRatio >= 0.46) {
      kind = room.area >= largestArea * 0.42 ? "bedroom" : "office";
      confidence = kind === "bedroom" ? 0.68 : 0.61;
    } else if (room.area >= largestArea * 0.62 && aspect < 2.2) {
      kind = "dining";
      confidence = 0.64;
    } else {
      kind = "bedroom";
      confidence = 0.58;
    }

    const sameKindBefore = labelCounts.get(kind) ?? 0;
    labelCounts.set(kind, sameKindBefore + 1);
    const labels: Record<RoomGuess["kind"], string> = {
      bedroom: `Bedroom ${sameKindBefore + 1}`,
      living: "Living room",
      office: "Study",
      dining: "Dining room",
      circulation: "Hallway",
    };

    return { ...room, kind, confidence, label: labels[kind] };
  });
}

/** Id of the detected room whose floor cells contain the point, or -1 (wall, outside, or too small to be a room). */
export function roomIdAtPoint(grid: FloorGrid, x: number, y: number): number {
  const cx = Math.floor((x - grid.originX) / grid.cellSize);
  const cy = Math.floor((y - grid.originY) / grid.cellSize);
  if (cx < 0 || cy < 0 || cx >= grid.columns || cy >= grid.rows) return -1;
  return grid.roomAt[cy * grid.columns + cx];
}

/**
 * Detects rooms and guesses labels. User-given `RoomName`s override the guessed label of the room that contains
 * their anchor point (and keep that room out of the "circulation" filter via `named`). Zones are not rooms and are ignored here.
 */
export function inferFurnitureRooms(
  walls: Wall[],
  openings: Opening[],
  areas: readonly Area[] = [],
): { rooms: RoomGuess[]; cellSize: number } {
  const { rooms, grid } = inferWithGrid(walls, openings, areas);
  return { rooms, cellSize: grid?.cellSize ?? 0 };
}

/** Rooms (with user names applied) plus the floor grid used to resolve points to rooms; grid is null for an empty plan. */
export function detectRooms(walls: Wall[], openings: Opening[], areas: readonly Area[] = []) {
  return inferWithGrid(walls, openings, areas);
}

function inferWithGrid(walls: Wall[], openings: Opening[], areas: readonly Area[]): { rooms: RoomGuess[]; grid: FloorGrid | null } {
  if (walls.length === 0) return { rooms: [], grid: null };
  const raster = rasterizeRooms(walls, openings);
  const rooms = applyRoomNames(classifyRooms(raster.rooms, raster.bounds), raster.grid, areas);
  return { rooms, grid: raster.grid };
}

/** Overrides the guessed label of each room that contains a user `RoomName` anchor. Mutates and returns `rooms`. */
export function applyRoomNames<T extends RoomGuess>(rooms: T[], grid: FloorGrid, areas: readonly Area[]): T[] {
  for (const area of areas) {
    if (area.type !== "room") continue;
    const room = rooms[roomIdAtPoint(grid, area.x, area.y)];
    if (room) {
      room.label = area.name;
      room.named = true;
    }
  }
  return rooms;
}

/** The detected room at a point (with user names applied), or null. */
export function roomAtPoint(walls: Wall[], openings: Opening[], areas: readonly Area[], x: number, y: number): RoomGuess | null {
  const { rooms, grid } = inferWithGrid(walls, openings, areas);
  if (!grid) return null;
  return rooms[roomIdAtPoint(grid, x, y)] ?? null;
}

/**
 * Detected rooms followed by one pseudo-room per user zone, for features that work on "a space the user named"
 * (Room Design). Furnishing and compliance keep using `inferFurnitureRooms`, which never includes zones.
 */
export function designSpaces(walls: Wall[], openings: Opening[], areas: readonly Area[] = []): RoomGuess[] {
  const rooms = inferFurnitureRooms(walls, openings, areas).rooms;
  const zones: RoomGuess[] = [];
  for (const a of areas) {
    if (a.type !== "zone") continue;
    zones.push({
      id: ZONE_ROOM_ID_BASE + zones.length,
      label: a.name,
      kind: "office",
      minX: a.minX,
      minY: a.minY,
      maxX: a.maxX,
      maxY: a.maxY,
      centerX: (a.minX + a.maxX) / 2,
      centerY: (a.minY + a.maxY) / 2,
      area: (a.maxX - a.minX) * (a.maxY - a.minY),
      confidence: 1,
      doorCount: 0,
      named: true,
      zone: true,
    });
  }
  return [...rooms, ...zones];
}
