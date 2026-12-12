import { rasterizeRooms, type DetectedRoom } from "../furniture/roomInference";
import { pointAlongWall, wallLength } from "./geometry";
import type { Opening, Wall } from "./types";

/** A door joining two detected rooms, or a room to the outside. `to: "outside"` marks an entrance. */
export type DoorLink = { openingId: string; from: number; to: number | "outside" };

export type RoomGraph = {
  /** Enclosed rooms detected from the walls, numbered in scan order (top-left first). */
  rooms: DetectedRoom[];
  links: DoorLink[];
  /** Rooms reached directly from outside through a door. */
  entranceRoomIds: number[];
  /** Rooms with a door path from any entrance. Empty when there is no entrance. */
  reachable: number[];
  /** Rooms with no door path from any entrance (only meaningful when an entrance exists). */
  unreachable: number[];
};

type Side = { kind: "room"; id: number } | { kind: "outside" } | { kind: "other" };

const SAMPLE_STEPS = [1.7, 2.6];

/**
 * Builds the room/door graph of a scene. Pure and deterministic: rooms come from the wall raster,
 * and each door is attributed to the cells on either side of its wall.
 */
export function buildRoomGraph(walls: Wall[], openings: Opening[]): RoomGraph {
  const empty: RoomGraph = { rooms: [], links: [], entranceRoomIds: [], reachable: [], unreachable: [] };
  if (walls.length === 0) return empty;

  const { grid, rooms, exterior } = rasterizeRooms(walls, openings);
  if (rooms.length === 0) return empty;

  const sideAt = (x: number, y: number): Side | null => {
    const column = Math.floor((x - grid.originX) / grid.cellSize);
    const row = Math.floor((y - grid.originY) / grid.cellSize);
    if (column < 0 || row < 0 || column >= grid.columns || row >= grid.rows) return { kind: "outside" };
    const index = row * grid.columns + column;
    const room = grid.roomAt[index];
    if (room >= 0) return { kind: "room", id: room };
    if (exterior[index]) return { kind: "outside" };
    return { kind: "other" };
  };

  const links: DoorLink[] = [];
  for (const opening of openings) {
    if (opening.type !== "door") continue;
    const wall = walls.find((candidate) => candidate.id === opening.wallId);
    if (!wall) continue;
    const length = wallLength(wall);
    if (length === 0) continue;

    const centre = pointAlongWall(wall, opening.positionOnWall);
    const nx = -(wall.y2 - wall.y1) / length;
    const ny = (wall.x2 - wall.x1) / length;

    let front: Side = { kind: "other" };
    let back: Side = { kind: "other" };
    for (const step of SAMPLE_STEPS) {
      const offset = wall.thickness / 2 + grid.cellSize * step;
      const a = sideAt(centre.x + nx * offset, centre.y + ny * offset);
      const b = sideAt(centre.x - nx * offset, centre.y - ny * offset);
      if (a && (front.kind === "other" || a.kind !== "other")) front = a;
      if (b && (back.kind === "other" || b.kind !== "other")) back = b;
      if (front.kind !== "other" && back.kind !== "other") break;
    }

    if (front.kind === "room" && back.kind === "room" && front.id !== back.id) {
      links.push({ openingId: opening.id, from: front.id, to: back.id });
    } else if (front.kind === "room" && back.kind === "outside") {
      links.push({ openingId: opening.id, from: front.id, to: "outside" });
    } else if (back.kind === "room" && front.kind === "outside") {
      links.push({ openingId: opening.id, from: back.id, to: "outside" });
    }
  }

  const entranceRoomIds = [...new Set(links.filter((link) => link.to === "outside").map((link) => link.from))].sort((a, b) => a - b);

  const adjacency = new Map<number, number[]>(rooms.map((room) => [room.id, []]));
  for (const link of links) {
    if (link.to === "outside") continue;
    adjacency.get(link.from)?.push(link.to);
    adjacency.get(link.to)?.push(link.from);
  }

  const seen = new Set<number>(entranceRoomIds);
  const queue = [...entranceRoomIds];
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const next of adjacency.get(id) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }

  const reachable = [...seen].sort((a, b) => a - b);
  const unreachable = entranceRoomIds.length === 0 ? [] : rooms.map((room) => room.id).filter((id) => !seen.has(id));
  return { rooms, links, entranceRoomIds, reachable, unreachable };
}

/** Display name for a detected room, 1-based. */
export function roomName(room: Pick<DetectedRoom, "id">): string {
  return `Room ${room.id + 1}`;
}

/** Deterministic one-line-per-room description: area, centre, and what each room's doors lead to. */
export function describeRooms(graph: RoomGraph): string[] {
  return graph.rooms.map((room) => {
    const targets = graph.links.flatMap((link) => {
      if (link.from === room.id) return [link.to === "outside" ? "outside" : roomName(graph.rooms[link.to])];
      if (link.to === room.id) return [roomName(graph.rooms[link.from])];
      return [];
    });
    const doors = targets.length > 0 ? `doors to ${targets.join(", ")}` : "no doors";
    const flag = graph.unreachable.includes(room.id) ? " [UNREACHABLE]" : "";
    return `${roomName(room)}: ~${room.area.toFixed(0)} sq ft, centre (${room.centerX.toFixed(1)}, ${room.centerY.toFixed(1)}), ${doors}${flag}`;
  });
}
