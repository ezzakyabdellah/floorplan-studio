import { z } from "zod";
import { DomainError } from "../shared/errors";
import type { IdGenerator } from "../shared/ids";
import { pointAtDistance, wallLength } from "../floorplan/geometry";
import { FURNITURE_KINDS, type Furniture, type FurnitureKind, type FurnitureSource, type Opening, type Wall } from "../floorplan/types";
import { furnitureCatalogItem } from "./catalog";
import type { FurniturePlan } from "./geometryPlanner";
import { validateFurnitureSuggestions } from "./placementValidator";
import type { RoomGuess } from "./roomInference";

/**
 * The model returns compact rows: {"furniture":[[roomId,"bed",centerX,centerY,rotationDeg]]}.
 * Parsing is lenient (bare arrays and object rows are accepted); each row is sanitised separately.
 */
export type RawFurnitureRow = {
  roomId?: unknown;
  kind?: unknown;
  x?: unknown;
  y?: unknown;
  rotationDeg?: unknown;
  confidence?: unknown;
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function normalizeRow(item: unknown): RawFurnitureRow {
  if (Array.isArray(item)) {
    const [roomId, kind, x, y, rotationDeg, confidence] = item;
    return { roomId, kind, x, y, rotationDeg, confidence };
  }
  return isRecord(item) ? (item as RawFurnitureRow) : {};
}

export const furnitureResponseSchema = z
  .union([z.array(z.unknown()), z.object({ furniture: z.array(z.unknown()) })])
  .transform((value): RawFurnitureRow[] => (Array.isArray(value) ? value : value.furniture).map(normalizeRow));

/** "Any JSON" mode: the response shape is checked locally, not by the provider's structured output. */
export const FURNITURE_JSON_SCHEMA: Record<string, unknown> = {};

/** Salvages complete `[roomId,"kind",x,y,rot]` rows from truncated or malformed output. */
export function recoverCompleteFurnitureRows(text: string): { furniture: unknown[] } | undefined {
  const rowPattern = /\[\s*(\d+)\s*,\s*"([^"]+)"\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/g;
  const rows = Array.from(text.matchAll(rowPattern), ([, roomId, kind, x, y, rotationDeg]) => [Number(roomId), kind, Number(x), Number(y), Number(rotationDeg)]);
  return rows.length > 0 ? { furniture: rows } : undefined;
}

function roomContext(room: RoomGuess) {
  return `Room ${room.id} (${room.kind}): X ${room.minX.toFixed(1)} to ${room.maxX.toFixed(1)} ft; Y ${room.minY.toFixed(1)} to ${room.maxY.toFixed(1)} ft; width ${(room.maxX - room.minX).toFixed(1)} ft; depth ${(room.maxY - room.minY).toFixed(1)} ft; area ${room.area.toFixed(1)} sq ft; doors ${room.doorCount}.`;
}

export function buildFurniturePrompt(walls: Wall[], openings: Opening[], rooms: RoomGuess[]): string {
  const wallDimensions = walls.map(
    (wall) =>
      `Wall ${wall.id}: (${wall.x1.toFixed(1)}, ${wall.y1.toFixed(1)}) to (${wall.x2.toFixed(1)}, ${wall.y2.toFixed(1)}); thickness ${wall.thickness.toFixed(2)} ft; height ${wall.height.toFixed(1)} ft.`,
  );
  const openingDimensions = openings.map((opening) => {
    const wall = walls.find((w) => w.id === opening.wallId);
    const center = wall ? pointAtDistance(wall, opening.positionOnWall * wallLength(wall)) : null;
    return `${opening.type} on wall ${opening.wallId}, position ${opening.positionOnWall.toFixed(3)}, width ${opening.width.toFixed(1)} ft${center ? `, center (${center.x.toFixed(1)}, ${center.y.toFixed(1)})` : ""}.`;
  });

  return [
    "Plan furniture like an interior designer. Units are feet; ground plane is X/Y (Y becomes 3D depth).",
    "Choose one sensible primary furniture item per usable room. Bedrooms need a bed, living rooms a sofa, studies a desk, dining rooms a dining-table. Keep hallways clear. At most one primary item per room, max 5 items.",
    "Use all room, wall, and opening dimensions to choose furniture center points. Place items away from walls and door approaches. Furniture dimensions are assigned locally from the selected type.",
    `Allowed kinds: ${FURNITURE_KINDS.join(", ")}. Return compact JSON only as {"furniture":[[0,"bed",10,10,0]]}. Each row is [roomId, kind, centerX, centerY, rotationDeg]. Use room IDs exactly; do not copy room measurements into the output.`,
    "Detected rooms and their complete dimensions:",
    rooms.map(roomContext).join("\n"),
    "Every wall and its dimensions:",
    wallDimensions.join("\n"),
    "Every door and window with dimensions and locations:",
    openingDimensions.join("\n"),
  ].join("\n\n");
}

/** Rows with an unknown room, unknown kind, or non-finite numbers are dropped. Sizes come from the catalog. */
export function suggestionsFromRows(rows: RawFurnitureRow[], rooms: RoomGuess[], source: FurnitureSource, ids: IdGenerator): Furniture[] {
  const roomById = new Map(rooms.map((room) => [room.id, room]));
  return rows.flatMap((row) => {
    if (typeof row.roomId !== "number" || !Number.isInteger(row.roomId)) return [];
    if (typeof row.kind !== "string" || !(FURNITURE_KINDS as readonly string[]).includes(row.kind)) return [];
    const room = roomById.get(row.roomId);
    const numbers = [row.x, row.y, row.rotationDeg];
    if (!room || !numbers.every((v) => typeof v === "number" && Number.isFinite(v))) return [];
    const kind = row.kind as FurnitureKind;
    const { width, depth, height } = furnitureCatalogItem(kind);
    return [
      {
        id: ids(),
        roomId: row.roomId,
        kind,
        source,
        roomLabel: room.label,
        x: row.x as number,
        y: row.y as number,
        width,
        depth,
        height,
        rotation: ((row.rotationDeg as number) * Math.PI) / 180,
        confidence: typeof row.confidence === "number" && Number.isFinite(row.confidence) ? Math.max(0, Math.min(1, row.confidence)) : room.confidence,
      },
    ];
  });
}

const PRIMARY_KINDS = new Set<FurnitureKind>(["bed", "sofa", "desk", "dining-table"]);

/**
 * Validates the AI's suggestions locally. A rejected placement is nudged to the nearest geometry-planner
 * spot of the same kind in the same room; then missing pieces are completed from the geometry plan.
 * Throws a DomainError when nothing fits safely.
 */
export function mergeWithGeometry(walls: Wall[], openings: Opening[], suggestions: Furniture[], geometry: FurniturePlan): Furniture[] {
  const initiallyValid = validateFurnitureSuggestions(walls, openings, suggestions);
  const recovered = suggestions.map((s) => {
    if (initiallyValid.some((item) => item.id === s.id)) return s;
    const match = geometry.furniture
      .filter((item) => item.roomId === s.roomId && item.kind === s.kind)
      .sort((a, b) => Math.hypot(a.x - s.x, a.y - s.y) - Math.hypot(b.x - s.x, b.y - s.y))[0];
    return match ? { ...s, x: match.x, y: match.y, rotation: match.rotation } : s;
  });
  const furniture = validateFurnitureSuggestions(walls, openings, recovered);
  if (furniture.length === 0) {
    throw new DomainError("VALIDATION", "The local model's furniture suggestions did not fit safely inside the detected rooms.");
  }

  const roomsWithAiPrimary = new Set(furniture.filter((f) => PRIMARY_KINDS.has(f.kind)).map((f) => f.roomId));
  const extras = geometry.furniture.filter(
    (item) =>
      !furniture.some((placed) => placed.roomId === item.roomId && placed.kind === item.kind) &&
      !(PRIMARY_KINDS.has(item.kind) && roomsWithAiPrimary.has(item.roomId)),
  );
  return validateFurnitureSuggestions(walls, openings, [...furniture, ...extras]);
}
