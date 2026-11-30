import { VISION_INPUT_SIZE, type VisionModelConfig } from "./types";

export const VISION_MODEL_PRESETS: Record<string, VisionModelConfig> = {
  current: {
    url: "/models/floorplan-layout.onnx",
    inputSize: VISION_INPUT_SIZE,
    resizeMode: "letterbox",
    normalization: "unit",
    padding: [114, 114, 114],
    classRoles: { 0: null, 1: "wall", 2: "door", 3: "window" },
  },
  yytsi: {
    url: "/models/yytsi-floorplan.onnx",
    inputSize: 512,
    resizeMode: "letterbox",
    normalization: "imagenet",
    padding: [124, 116, 104],
    classRoles: { 0: null, 1: "wall", 2: "door", 3: "window" },
  },
  openbim: {
    url: "/models/openbim-floorplan.onnx",
    inputSize: 512,
    resizeMode: "stretch",
    normalization: "imagenet",
    padding: [114, 114, 114],
    classRoles: { 0: null, 1: "wall", 2: "window", 3: "door" },
  },
};

// Post-processing thresholds for the segmentation path.
export const SEGMENTATION_CONFIDENCE_MARGIN = 0.5;

export const MIN_WALL_THICKNESS_FEET = 0.1;

export const MAX_PARALLEL_WALL_GAP_FEET = 1.5;

export const MIN_PARALLEL_OVERLAP = 0.35;

export const MIN_WALL_COMPONENT_RATIO = 0.00005;

// Keep small opening fragments from scans; assignment still requires a nearby wall.
export const MIN_OPENING_COMPONENT_RATIO = 0.000075;

/** Environment values that select the model; injected so the domain never reads `import.meta.env`. */
export type VisionEnv = { preset?: string; modelUrl?: string };

/** `VITE_FLOORPLAN_MODEL` picks a preset (default `current`); `VITE_FLOORPLAN_ONNX_MODEL` overrides its URL. */
export function resolveVisionModelConfig(env: VisionEnv = {}): VisionModelConfig {
  const presetName = env.preset?.trim();
  const preset = (presetName ? VISION_MODEL_PRESETS[presetName] : undefined) ?? VISION_MODEL_PRESETS.current;
  const url = env.modelUrl?.trim() || preset.url;
  return { ...preset, url };
}
