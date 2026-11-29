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
