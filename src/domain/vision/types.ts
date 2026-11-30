import type { Opening, OpeningType, Wall } from "../floorplan/types";

export const VISION_INPUT_SIZE = 640;

export type VisionClassRole = "wall" | OpeningType | null;

export type VisionModelConfig = {
  url: string;
  inputSize: number;
  resizeMode: "letterbox" | "stretch";
  normalization: "unit" | "imagenet";
  padding: [number, number, number];
  classRoles: Record<number, VisionClassRole>;
};

export type VisionModelAvailability = {
  available: boolean;
  url: string;
  reason?: string;
};

export type VisionSource = "onnx" | "heuristic";

export type VisionOutputMap = Record<
  string,
  { data: Float32Array | Uint8Array; dims: readonly number[] }
>;

export type VisionDebugEvent =
  | { stage: "availability"; availability: VisionModelAvailability }
  | {
      stage: "input";
      inputName: string;
      dims: readonly number[];
      transform: ImageTransform;
      stats: { min: number; max: number };
    }
  | {
      stage: "output";
      name: string;
      dims: readonly number[];
      stats: { min: number; max: number };
    }
  | {
      stage: "detections";
      output: string;
      parsed: boolean;
      detectionCount: number;
      classCount: number;
    }
  | {
      stage: "detectionSegments";
      segmentCount: number;
      openingCount: number;
      segments: PixelSegment[];
      openings: PixelOpening[];
    }
  | {
      stage: "segmentation";
      channels: number;
      width: number;
      height: number;
      segmentCount: number;
      openingCount: number;
      segments: PixelSegment[];
      openings: PixelOpening[];
    }
  | {
      stage: "sanitize";
      droppedSegments: number;
      recoveredSegments: number;
    }
  | {
      stage: "planSanitize";
      recoveredWalls: number;
      recoveredOpenings: number;
    }
  | {
      stage: "plan";
      wallCount: number;
      openingCount: number;
      worldWidth: number;
      worldHeight: number;
      walls: Wall[];
      openings: Opening[];
    };

export type PlanMeta = {
  minX: number;
  minY: number;
  margin: number;
  feetPerPixel: number;
};

export type ImageTransform = {
  imageWidth: number;
  imageHeight: number;
  scale: number;
  scaleX?: number;
  scaleY?: number;
  padX: number;
  padY: number;
};

export type Orientation = "h" | "v";

export type PixelSegment = {
  orientation: Orientation;
  start: number;
  end: number;
  center: number;
  thickness: number;
};

export type PixelOpening = {
  type: OpeningType;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  score: number;
};

export type Detection = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  classId: number;
  score: number;
};

export type ParsedDetections = {
  detections: Detection[];
  classCount: number;
};

export type ImageVectorOptions = {
  threshold: number;
  contrast: number;
  invert: boolean;
  feetPer100Pixels: number;
  minSegmentPixels?: number;
  minComponentPixels?: number;
  maxDimension?: number;
};

export type VectorizedPlan = {
  walls: Wall[];
  openings: Opening[];
  pixelWidth: number;
  pixelHeight: number;
  worldWidth: number;
  worldHeight: number;
  segmentCount: number;
  openingCount: number;
};

export type PreviewStats = {
  width: number;
  height: number;
  wallPixels: number;
};

export type VisionExtractionOptions = ImageVectorOptions & {
  preferHeuristic?: boolean;
  allowFallback?: boolean;
  debug?: (event: VisionDebugEvent) => void;
  signal?: AbortSignal;
};

export type VisionExtractionResult = VectorizedPlan & {
  source: VisionSource;
  modelUrl: string;
  inferenceMs: number;
  fallbackReason?: string;
};
