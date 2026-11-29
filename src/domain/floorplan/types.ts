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

/** Persisted floor-plan document and exported scene file format (v1). */
export type FloorPlanDoc = {
  version: 1;
  name?: string;
  walls: Wall[];
  openings: Opening[];
  furniture?: Furniture[];
  furnitureScaleFactor?: number;
};

export type Vec2 = { x: number; y: number };

/** Display/input unit for the floor plan. Stored geometry remains in feet. */
export type FloorPlanUnit = "ft" | "in" | "mm" | "cm" | "m";

export type ActiveTool = "select" | "wall" | "door" | "window";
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
