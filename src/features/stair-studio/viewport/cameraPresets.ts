export type ModelBounds = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
  centerX: number;
  centerZ: number;
};

export type CameraPresetName = "iso" | "front" | "side" | "top";

export const CAMERA_PRESETS: Array<{ id: CameraPresetName; label: string }> = [
  { id: "iso", label: "Iso" },
  { id: "front", label: "Front" },
  { id: "side", label: "Side" },
  { id: "top", label: "Top" },
];

export type CameraPose = { position: [number, number, number]; target: [number, number, number] };

/** Camera placement for a named view of the model (scene units are feet; y is up). */
export function cameraPreset(bounds: ModelBounds, name: CameraPresetName = "iso"): CameraPose {
  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ, 4);
  const { centerX: cx, centerZ: cz, maxY } = bounds;
  const target: [number, number, number] = [cx, maxY * 0.4, cz];
  switch (name) {
    case "front":
      return { position: [cx, Math.max(maxY * 0.55, 4), cz + span * 2.2], target };
    case "side":
      return { position: [cx + span * 2.2, Math.max(maxY * 0.55, 4), cz], target };
    case "top":
      // A hair off vertical keeps the orbit controls out of gimbal lock.
      return { position: [cx, Math.max(span * 2.2, maxY * 2), cz + 0.001], target: [cx, 0, cz] };
    default:
      return { position: [cx + span * 1.25, Math.max(maxY * 1.35, 8), cz + span * 1.55], target };
  }
}
