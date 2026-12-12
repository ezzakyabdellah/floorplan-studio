import { DomainError } from "../shared/errors";
import type { IdGenerator } from "../shared/ids";
import { MIN_ZONE_SIZE_FT, normalizeAreaName } from "./areas";
import { normalizeFurnitureScaleFactor } from "./furnitureScale";
import {
  FURNITURE_KINDS,
  type Area,
  type FloorPlanDoc,
  type Furniture,
  type FurnitureKind,
  type FurnitureSource,
  type Opening,
  type Wall,
} from "./types";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const finiteNumber = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const fail = (message: string) => new DomainError("VALIDATION", message);

export function buildSceneFile(
  walls: Wall[],
  openings: Opening[],
  name: string,
  furniture: Furniture[] = [],
  furnitureScaleFactor = 1,
): FloorPlanDoc {
  return {
    version: 1,
    name,
    walls: walls.map((wall) => ({ ...wall })),
    openings: openings.map((opening) => ({ ...opening })),
    furniture: furniture.map((item) => ({ ...item })),
    furnitureScaleFactor: normalizeFurnitureScaleFactor(furnitureScaleFactor),
  };
}

export function serializeSceneFile(scene: FloorPlanDoc): string {
  return JSON.stringify(scene, null, 2);
}

const MAX_AREAS = 200;

function sanitizeAreas(value: unknown, newId: IdGenerator): Area[] {
  if (!Array.isArray(value)) return [];
  const areas: Area[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    if (areas.length >= MAX_AREAS) break;
    if (!isRecord(item) || typeof item.name !== "string") continue;
    const name = normalizeAreaName(item.name);
    if (!name) continue;
    const id = typeof item.id === "string" && item.id.length > 0 ? item.id : newId();
    if (ids.has(id)) continue;
    if (item.type === "room") {
      const x = finiteNumber(item.x, Number.NaN);
      const y = finiteNumber(item.y, Number.NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      ids.add(id);
      areas.push({ id, type: "room", name, x, y });
    } else if (item.type === "zone") {
      const [a, b, c, d] = [item.minX, item.minY, item.maxX, item.maxY].map((v) => finiteNumber(v, Number.NaN));
      if (![a, b, c, d].every(Number.isFinite)) continue;
      const minX = Math.min(a, c);
      const maxX = Math.max(a, c);
      const minY = Math.min(b, d);
      const maxY = Math.max(b, d);
      if (maxX - minX < MIN_ZONE_SIZE_FT || maxY - minY < MIN_ZONE_SIZE_FT) continue;
      ids.add(id);
      areas.push({ id, type: "zone", name, minX, minY, maxX, maxY });
    }
  }
  return areas;
}

/** Lenient import: sanitises, clamps, and skips bad rows. Ids for rows missing one come from `newId`. */
export function parseSceneFile(raw: string, newId: IdGenerator): FloorPlanDoc {
  return sanitizeScene(parseJson(raw), newId);
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw fail("The selected file is not valid JSON.");
  }
}

/**
 * `allowEmpty` is for stored projects (a new plan has no walls yet); file imports require at least one wall.
 */
export function sanitizeScene(parsed: unknown, newId: IdGenerator, options: { allowEmpty?: boolean } = {}): FloorPlanDoc {
  if (!isRecord(parsed) || !Array.isArray(parsed.walls)) {
    throw fail("This file does not look like a FloorPlan Studio scene.");
  }

  const walls: Wall[] = [];
  const wallIds = new Set<string>();
  for (const item of parsed.walls) {
    if (!isRecord(item)) continue;
    const x1 = finiteNumber(item.x1, Number.NaN);
    const y1 = finiteNumber(item.y1, Number.NaN);
    const x2 = finiteNumber(item.x2, Number.NaN);
    const y2 = finiteNumber(item.y2, Number.NaN);
    if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
    if (Math.hypot(x2 - x1, y2 - y1) < 0.05) continue;

    const id = typeof item.id === "string" && item.id.length > 0 ? item.id : newId();
    if (wallIds.has(id)) continue;
    wallIds.add(id);
    walls.push({
      id,
      x1,
      y1,
      x2,
      y2,
      thickness: Math.max(0.05, finiteNumber(item.thickness, 0.5)),
      height: Math.max(1, finiteNumber(item.height, 8)),
    });
  }

  const openings: Opening[] = [];
  const openingIds = new Set<string>();
  if (Array.isArray(parsed.openings)) {
    for (const item of parsed.openings) {
      if (!isRecord(item)) continue;
      if (typeof item.wallId !== "string" || !wallIds.has(item.wallId)) continue;
      if (item.type !== "door" && item.type !== "window") continue;
      const id = typeof item.id === "string" && item.id.length > 0 ? item.id : newId();
      if (openingIds.has(id)) continue;
      openingIds.add(id);
      openings.push({
        id,
        wallId: item.wallId,
        type: item.type,
        positionOnWall: Math.max(0.02, Math.min(0.98, finiteNumber(item.positionOnWall, 0.5))),
        width: Math.max(0.5, finiteNumber(item.width, 3)),
      });
    }
  }

  if (walls.length === 0 && !options.allowEmpty) throw fail("The scene does not contain any valid walls.");

  const furniture: Furniture[] = [];
  const furnitureIds = new Set<string>();
  if (Array.isArray(parsed.furniture)) {
    for (const item of parsed.furniture) {
      if (!isRecord(item) || !FURNITURE_KINDS.includes(item.kind as FurnitureKind)) continue;
      const x = finiteNumber(item.x, Number.NaN);
      const y = finiteNumber(item.y, Number.NaN);
      const width = finiteNumber(item.width, Number.NaN);
      const depth = finiteNumber(item.depth, Number.NaN);
      const height = finiteNumber(item.height, Number.NaN);
      const rotation = finiteNumber(item.rotation, 0);
      const roomId = finiteNumber(item.roomId, Number.NaN);
      if (![x, y, width, depth, height, roomId].every(Number.isFinite)) continue;
      if (width <= 0 || depth <= 0 || height <= 0) continue;

      const id = typeof item.id === "string" && item.id.length > 0 ? item.id : newId();
      if (furnitureIds.has(id)) continue;
      furnitureIds.add(id);
      const source: FurnitureSource =
        item.source === "gemini" ? "gemini" : item.source === "local-llm" ? "local-llm" : "geometry";
      furniture.push({
        id,
        roomId: Math.max(0, Math.floor(roomId)),
        kind: item.kind as FurnitureKind,
        source,
        roomLabel: typeof item.roomLabel === "string" ? item.roomLabel : "Room",
        x,
        y,
        width,
        depth,
        height,
        rotation,
        confidence: Math.max(0, Math.min(1, finiteNumber(item.confidence, 0.5))),
      });
    }
  }

  const areas = sanitizeAreas(parsed.areas, newId);

  return {
    version: 1,
    name: typeof parsed.name === "string" ? parsed.name : "Imported Floor Plan",
    walls,
    openings,
    furniture,
    ...(areas.length > 0 ? { areas } : {}),
    furnitureScaleFactor: normalizeFurnitureScaleFactor(finiteNumber(parsed.furnitureScaleFactor, 1)),
  };
}
