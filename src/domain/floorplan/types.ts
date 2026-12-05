/** Floor-plan geometry is stored in feet. */
export type Wall = {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness: number;
  height: number;
};

export type OpeningType = "door" | "window";

export type Opening = {
  id: string;
  wallId: string;
  type: OpeningType;
  positionOnWall: number;
  width: number;
};

export const FURNITURE_KINDS = [
  "bed",
  "nightstand",
  "wardrobe",
  "sofa",
  "coffee-table",
  "media-console",
  "desk",
  "desk-chair",
  "dining-table",
  "chair",
] as const;
export type FurnitureKind = (typeof FURNITURE_KINDS)[number];

export type FurnitureSource = "gemini" | "local-llm" | "geometry";

export type Furniture = {
  id: string;
  roomId: number;
  kind: FurnitureKind;
  source: FurnitureSource;
  roomLabel: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  height: number;
  rotation: number;
  confidence: number;
};

/**
 * A user-given name for a detected room. Anchored to a point inside the room (where the user clicked), not to
 * a detected room id, so the name survives wall edits as long as the point stays inside the same room.
 */
export type RoomName = { id: string; type: "room"; name: string; x: number; y: number };
/** A named rectangular region (e.g. "Dining area" inside an open-plan room). Informational; walls are unaffected. */
export type Zone = { id: string; type: "zone"; name: string; minX: number; minY: number; maxX: number; maxY: number };
export type Area = RoomName | Zone;

/** Persisted floor-plan document and exported scene file format (v1). */
export type FloorPlanDoc = {
  version: 1;
  name?: string;
  walls: Wall[];
  openings: Opening[];
  furniture?: Furniture[];
  areas?: Area[];
  furnitureScaleFactor?: number;
};

export type Vec2 = { x: number; y: number };

/** Display/input unit for the floor plan. Stored geometry remains in feet. */
export type FloorPlanUnit = "ft" | "in" | "mm" | "cm" | "m";

export type ActiveTool = "select" | "wall" | "door" | "window" | "label";
export type ActiveView = "2d" | "3d";
/** 3D scene lighting preset. */
export type SceneEnvironment = "sunny" | "night";

export const DEFAULTS = {
  wallThickness: 0.5,
  wallHeight: 8,
  doorWidth: 3,
  windowWidth: 4,
  doorHeight: 6.8,
  windowSill: 3,
  windowHeight: 3.8,
  minDoorWidthInches: 32,
} as const;
