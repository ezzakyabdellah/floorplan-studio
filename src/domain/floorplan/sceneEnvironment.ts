import type { SceneBounds } from "./geometry";
import type { SceneEnvironment } from "./types";

export const SCENE_PALETTES = {
  sunny: {
    sky: "#dce8ef",
    fog: "#dce8ef",
    floorBase: "#c9beac",
    floorTop: "#e5ddcf",
    gridCell: "#a99f90",
    gridSection: "#8c806e",
    shadow: "#665748",
    shadowOpacity: 0.24,
  },
  night: {
    sky: "#070b14",
    fog: "#070b14",
    floorBase: "#222a38",
    floorTop: "#2e394b",
    gridCell: "#2c3a4f",
    gridSection: "#1a2434",
    shadow: "#000000",
    shadowOpacity: 0.42,
  },
} as const satisfies Record<SceneEnvironment, Record<string, string | number>>;

/** Fog near/far. Night pushes the far plane out (span factor 4.8 vs 3.8) to keep the same visual depth. */
export function fogRange(span: number, environment: SceneEnvironment): { near: number; far: number } {
  return { near: span * 1.7, far: span * (environment === "night" ? 4.8 : 3.8) };
}

export type CameraFraming = {
  position: [number, number, number];
  target: [number, number, number];
};

/** Initial/refit camera for a plan. Scene space maps plan x→x, plan y→z, height→y. */
export function cameraFraming(bounds: SceneBounds): CameraFraming {
  const span = Math.max(bounds.width, bounds.height);
  const distance = Math.max(span * 0.95, 16);
  const height = Math.max(span * 0.72, 12);
  return {
    position: [bounds.centerX + distance * 0.55, height, bounds.centerY + distance * 0.85],
    target: [bounds.centerX, 2.5, bounds.centerY],
  };
}
