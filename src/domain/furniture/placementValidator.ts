import type { Furniture, FurnitureSource, Opening, Wall } from "../floorplan/types";
import {
  classifyRooms,
  clamp,
  getDoorTargets,
  rasterizeRooms,
  type DoorTarget,
  type FloorGrid,
  type RoomGuess,
} from "./roomInference";

export function footprintFitsRoom(
  room: RoomGuess,
  grid: FloorGrid,
  x: number,
  y: number,
  width: number,
  depth: number,
  rotation: number,
) {
  const rotated = Math.abs(Math.sin(rotation)) > 0.5;
  const halfWidth = (rotated ? depth : width) / 2;
  const halfDepth = (rotated ? width : depth) / 2;
  const clearance = grid.cellSize * 0.4;
  if (
    x - halfWidth < room.minX + clearance ||
    x + halfWidth > room.maxX - clearance ||
    y - halfDepth < room.minY + clearance ||
    y + halfDepth > room.maxY - clearance
  ) {
    return false;
  }

  const sampleStep = Math.max(grid.cellSize * 2, Math.min(1.25, Math.min(width, depth) / 3));
  for (let sampleY = y - halfDepth + clearance; sampleY <= y + halfDepth - clearance; sampleY += sampleStep) {
    for (let sampleX = x - halfWidth + clearance; sampleX <= x + halfWidth - clearance; sampleX += sampleStep) {
      const cellX = Math.floor((sampleX - grid.originX) / grid.cellSize);
      const cellY = Math.floor((sampleY - grid.originY) / grid.cellSize);
      if (
        cellX < 0 ||
        cellY < 0 ||
        cellX >= grid.columns ||
        cellY >= grid.rows ||
        grid.roomAt[cellY * grid.columns + cellX] !== room.id
      ) {
        return false;
      }
    }
  }

  return true;
}

export function overlapsFurniture(
  x: number,
  y: number,
  width: number,
  depth: number,
  rotation: number,
  placed: Furniture[],
) {
  const rotated = Math.abs(Math.sin(rotation)) > 0.5;
  const halfWidth = (rotated ? depth : width) / 2;
  const halfDepth = (rotated ? width : depth) / 2;
  return placed.some((item) => {
    const otherRotated = Math.abs(Math.sin(item.rotation)) > 0.5;
    const otherHalfWidth = (otherRotated ? item.depth : item.width) / 2;
    const otherHalfDepth = (otherRotated ? item.width : item.depth) / 2;
    return (
      Math.abs(x - item.x) < halfWidth + otherHalfWidth + 0.25 &&
      Math.abs(y - item.y) < halfDepth + otherHalfDepth + 0.25
    );
  });
}

export function blocksDoorApproach(
  x: number,
  y: number,
  width: number,
  depth: number,
  rotation: number,
  doorTargets: DoorTarget[],
) {
  const rotated = Math.abs(Math.sin(rotation)) > 0.5;
  const halfWidth = (rotated ? depth : width) / 2;
  const halfDepth = (rotated ? width : depth) / 2;
  return doorTargets.some((door) => {
    const dx = Math.max(Math.abs(door.x - x) - halfWidth, 0);
    const dy = Math.max(Math.abs(door.y - y) - halfDepth, 0);
    return Math.hypot(dx, dy) < door.width / 2 + 0.8;
  });
}

export function validateFurnitureSuggestions(
  walls: Wall[],
  openings: Opening[],
  suggestions: Furniture[],
): Furniture[] {
  if (walls.length === 0) return [];
  const raster = rasterizeRooms(walls, openings);
  const rooms = classifyRooms(raster.rooms, raster.bounds);
  const roomsById = new Map(rooms.map((room) => [room.id, room]));
  const doorTargets = getDoorTargets(walls, openings);
  const accepted: Furniture[] = [];
  const maxWallHeight = Math.min(12, Math.max(...walls.map((wall) => wall.height)));

  for (const suggestion of suggestions.slice(0, 80)) {
    const room = roomsById.get(suggestion.roomId);
    if (!room || room.kind === "circulation") continue;
    if (
      ![suggestion.x, suggestion.y, suggestion.width, suggestion.depth, suggestion.height, suggestion.rotation].every(Number.isFinite) ||
      suggestion.width < 0.6 ||
      suggestion.depth < 0.6 ||
      suggestion.height < 0.3
    ) {
      continue;
    }

    const roomWidth = room.maxX - room.minX;
    const roomDepth = room.maxY - room.minY;
    if (
      suggestion.width > roomWidth * 0.78 ||
      suggestion.depth > roomDepth * 0.78 ||
      suggestion.height > maxWallHeight * 0.92
    ) {
      continue;
    }
    if (
      !footprintFitsRoom(
        room,
        raster.grid,
        suggestion.x,
        suggestion.y,
        suggestion.width,
        suggestion.depth,
        suggestion.rotation,
      ) ||
      blocksDoorApproach(
        suggestion.x,
        suggestion.y,
        suggestion.width,
        suggestion.depth,
        suggestion.rotation,
        doorTargets,
      ) ||
      overlapsFurniture(
        suggestion.x,
        suggestion.y,
        suggestion.width,
        suggestion.depth,
        suggestion.rotation,
        accepted.filter((item) => item.roomId === room.id),
      )
    ) {
      continue;
    }

    accepted.push({
      ...suggestion,
      roomLabel: room.label,
      confidence: clamp(suggestion.confidence, 0, 1),
      source: suggestion.source satisfies FurnitureSource,
    });
  }

  return accepted;
}
