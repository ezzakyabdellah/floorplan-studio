import { formatConstraints } from "./constraints";
import type { RoomState } from "./roomState";
import { lookDirection, type CameraStop } from "./walkthrough";

const n = (v: number) => (Math.round(v * 10) / 10).toFixed(1);

/** Builds the constrained image prompt for one camera stop. Deterministic for a given (state, style, stop). */
export function buildImagePrompt(state: RoomState, style: string, stop?: CameraStop, opts: { hasReference?: boolean } = {}): string {
  const lines = [
    `Photorealistic interior photograph of a ${state.name.toLowerCase()}.`,
    `Style: ${style.trim() || "modern, natural light, neutral palette"}.`,
    "Follow this room specification exactly. It is geometry that must not change:",
    formatConstraints(state),
  ];
  if (stop) {
    lines.push(
      `CAMERA: eye height ${n(stop.position.z)} ft at plan position (${n(stop.position.x)}, ${n(stop.position.y)}) ft, looking ${lookDirection(stop)}, horizontal field of view ${stop.fovDeg} degrees. ${stop.framing}`,
    );
  }
  if (opts.hasReference !== false) lines.push("Use the attached top-down layout reference only for positions; do not draw it, labels, or any text in the photo.");
  lines.push("No people. No text or labels in the image. No extra doors or windows.");
  return lines.join("\n");
}
