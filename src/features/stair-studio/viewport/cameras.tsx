import * as THREE from "three";
import { useEffect } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { type Point3 } from "../../../domain/stairs/layout3d";
import { cameraPreset, type CameraPresetName, type ModelBounds } from "./cameraPresets";
export function walkPointAt(path: Point3[], progress: number) {
  if (path.length <= 1) return path[0] ?? { x: 0, y: 0, z: 0 };
  const lengths: number[] = [];
  let total = 0;
  for (let index = 0; index < path.length - 1; index += 1) {
    const start = path[index];
    const end = path[index + 1];
    const length = Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z);
    lengths.push(length);
    total += length;
  }
  let remaining = Math.max(0, Math.min(1, progress)) * total;
  for (let index = 0; index < lengths.length; index += 1) {
    const length = lengths[index];
    if (remaining <= length || index === lengths.length - 1) {
      const t = length <= 0 ? 0 : remaining / length;
      const start = path[index];
      const end = path[index + 1];
      return {
        x: start.x + (end.x - start.x) * t,
        y: start.y + (end.y - start.y) * t,
        z: start.z + (end.z - start.z) * t,
      };
    }
    remaining -= length;
  }
  return path[path.length - 1];
}

export function WalkthroughCamera({
  active,
  progress,
  path,
}: {
  active: boolean;
  progress: number;
  path: Point3[];
}) {
  const camera = useThree((state) => state.camera);
  useFrame(() => {
    if (!active || path.length < 2) return;
    const eyeHeight = 5.5;
    const current = walkPointAt(path, progress);
    const next = walkPointAt(path, Math.min(1, progress + 0.04));
    camera.position.set(current.x, current.y + eyeHeight, current.z);
    camera.lookAt(next.x, next.y + eyeHeight, next.z);
  });
  return null;
}

/** Frames the model for the chosen preset. Refits whenever the model's bounds, the preset, or `nonce` changes. */
export function ViewCamera({ bounds, preset = "iso", nonce = 0 }: { bounds: ModelBounds; preset?: CameraPresetName; nonce?: number }) {
  const camera = useThree((state) => state.camera);
  const controls = useThree((state) => state.controls) as unknown as { target: THREE.Vector3; update: () => void } | null;
  useEffect(() => {
    const { position, target } = cameraPreset(bounds, preset);
    camera.position.set(...position);
    camera.lookAt(...target);
    if (controls) {
      controls.target.set(...target);
      controls.update();
    }
  }, [bounds, preset, nonce, camera, controls]);
  return null;
}
