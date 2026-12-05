import type { IdGenerator } from "../shared/ids";
import type { Area, Furniture, FurnitureKind, Opening, Wall } from "../floorplan/types";
import { blocksDoorApproach, footprintFitsRoom, overlapsFurniture } from "./placementValidator";
import {
  applyRoomNames,
  classifyRooms,
  getDoorTargets,
  rasterizeRooms,
  type FloorGrid,
  type RoomGuess,
} from "./roomInference";

export type FurniturePlan = {
  rooms: RoomGuess[];
  furniture: Furniture[];
  cellSize: number;
};

function suggestedFurniture(
  rooms: RoomGuess[],
  grid: FloorGrid,
  openings: Opening[],
  walls: Wall[],
  ids: IdGenerator,
): Furniture[] {
  const doorTargets = getDoorTargets(walls, openings);
  const placements: Furniture[] = [];

  const place = (
    room: RoomGuess,
    kind: FurnitureKind,
    widthRatio: number,
    depthRatio: number,
    height: number,
    preferred?: { x: number; y: number },
  ) => {
    const roomWidth = room.maxX - room.minX;
    const roomDepth = room.maxY - room.minY;
    const width = Math.max(0.65, roomWidth * widthRatio);
    const depth = Math.max(0.65, roomDepth * depthRatio);
    const rotations = [0, Math.PI / 2];
    const anchors = preferred
      ? [
          preferred,
          { x: preferred.x - roomWidth * 0.18, y: preferred.y },
          { x: preferred.x + roomWidth * 0.18, y: preferred.y },
          { x: preferred.x, y: preferred.y - roomDepth * 0.2 },
          { x: preferred.x, y: preferred.y + roomDepth * 0.2 },
          { x: room.centerX, y: room.centerY },
        ]
      : [
          { x: room.centerX, y: room.centerY },
          { x: room.minX + roomWidth * 0.38, y: room.centerY },
          { x: room.minX + roomWidth * 0.62, y: room.centerY },
          { x: room.centerX, y: room.minY + roomDepth * 0.38 },
          { x: room.centerX, y: room.minY + roomDepth * 0.62 },
        ];
    let best: { x: number; y: number; rotation: number; score: number } | null = null;

    for (const anchor of anchors) {
      for (const rotation of rotations) {
        const xs = preferred
          ? [anchor.x]
          : [anchor.x, anchor.x - roomWidth * 0.08, anchor.x + roomWidth * 0.08];
        const ys = preferred
          ? [anchor.y]
          : [anchor.y, anchor.y - roomDepth * 0.08, anchor.y + roomDepth * 0.08];

        for (const x of xs) {
          for (const y of ys) {
            if (!footprintFitsRoom(room, grid, x, y, width, depth, rotation)) continue;
            const placedInRoom = placements.filter((item) => item.roomLabel === room.label);
            if (overlapsFurniture(x, y, width, depth, rotation, placedInRoom)) continue;
            if (blocksDoorApproach(x, y, width, depth, rotation, doorTargets)) continue;

            const nearestDoor = doorTargets.reduce(
              (nearest, door) => Math.min(nearest, Math.hypot(door.x - x, door.y - y)),
              Number.POSITIVE_INFINITY,
            );
            const centerPenalty = Math.hypot(x - room.centerX, y - room.centerY);
            const score = Math.min(nearestDoor, Math.max(roomWidth, roomDepth)) - centerPenalty * 0.12;
            if (!best || score > best.score) best = { x, y, rotation, score };
          }
        }
      }
    }

    if (!best) return null;
    const item: Furniture = {
      id: ids(),
      roomId: room.id,
      kind,
      source: "geometry",
      roomLabel: room.label,
      x: best.x,
      y: best.y,
      width,
      depth,
      height,
      rotation: best.rotation,
      confidence: room.confidence,
    };
    placements.push(item);
    return item;
  };

  for (const room of rooms) {
    if (room.kind === "circulation") continue;
    const width = room.maxX - room.minX;
    const depth = room.maxY - room.minY;

    if (room.kind === "bedroom") {
      const bed = place(room, "bed", 0.43, 0.54, 0.9);
      if (bed) {
        const rotated = Math.abs(Math.sin(bed.rotation)) > 0.5;
        const bedWidth = rotated ? bed.depth : bed.width;
        const bedDepth = rotated ? bed.width : bed.depth;
        const nightstandWidth = Math.max(0.65, width * 0.12);
        const nightstandDepth = Math.max(0.65, depth * 0.12);
        place(
          room,
          "nightstand",
          nightstandWidth / width,
          nightstandDepth / depth,
          1.8,
          {
            x: bed.x - bedWidth / 2 - nightstandWidth / 2 - 0.35,
            y: bed.y - bedDepth * 0.24,
          },
        );
        place(
          room,
          "nightstand",
          nightstandWidth / width,
          nightstandDepth / depth,
          1.8,
          {
            x: bed.x + bedWidth / 2 + nightstandWidth / 2 + 0.35,
            y: bed.y - bedDepth * 0.24,
          },
        );
      }
      place(room, "wardrobe", 0.3, 0.12, 6.2, {
        x: room.minX + width * 0.79,
        y: room.minY + depth * 0.82,
      });
    } else if (room.kind === "living") {
      const sofa = place(room, "sofa", 0.5, 0.22, 2.8);
      place(room, "coffee-table", 0.25, 0.14, 1.35, {
        x: room.centerX,
        y: sofa ? sofa.y + depth * 0.22 : room.centerY,
      });
      place(room, "media-console", 0.4, 0.1, 2.2, {
        x: room.centerX,
        y: room.minY + depth * 0.16,
      });
    } else if (room.kind === "dining") {
      const table = place(room, "dining-table", 0.42, 0.32, 2.5);
      if (table) {
        place(room, "chair", 0.14, 0.14, 2.8, { x: table.x - table.width * 0.36, y: table.y });
        place(room, "chair", 0.14, 0.14, 2.8, { x: table.x + table.width * 0.36, y: table.y });
        place(room, "chair", 0.14, 0.14, 2.8, { x: table.x, y: table.y - table.depth * 0.4 });
        place(room, "chair", 0.14, 0.14, 2.8, { x: table.x, y: table.y + table.depth * 0.4 });
      }
    } else {
      const desk = place(room, "desk", 0.44, 0.2, 2.5, {
        x: room.centerX,
        y: room.minY + depth * 0.3,
      });
      place(room, "desk-chair", 0.17, 0.17, 2.7, {
        x: desk?.x ?? room.centerX,
        y: desk ? desk.y + depth * 0.2 : room.centerY,
      });
    }
  }

  return placements;
}

export function suggestFurnitureLayout(
  walls: Wall[],
  openings: Opening[],
  ids: IdGenerator,
  areas: readonly Area[] = [],
): FurniturePlan {
  if (walls.length === 0) return { rooms: [], furniture: [], cellSize: 0 };

  const raster = rasterizeRooms(walls, openings);
  const classifiedRooms = applyRoomNames(classifyRooms(raster.rooms, raster.bounds), raster.grid, areas);
  return {
    rooms: classifiedRooms,
    furniture: suggestedFurniture(
      classifiedRooms,
      raster.grid,
      openings,
      walls,
      ids,
    ),
    cellSize: raster.grid.cellSize,
  };
}
