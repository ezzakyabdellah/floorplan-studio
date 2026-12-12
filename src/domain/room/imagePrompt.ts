import { formatConstraints } from "./constraints";
import type { RoomState } from "./roomState";
import { describeView } from "./viewDescription";
import { lookDirection, type CameraStop } from "./walkthrough";

const n = (v: number) => (Math.round(v * 10) / 10).toFixed(1);
const DEFAULT_STYLE = "modern, natural light, neutral palette";

const lens = (fov: number) => (fov >= 78 ? "24mm wide-angle lens" : fov >= 70 ? "28mm lens" : "35mm lens");

/**
 * Plain-language prompt for text-only models (Z-Image-Turbo). No coordinates, ids or decimals: those come back as
 * stray digits in the picture. Placement is described from the camera's point of view instead, and only what is
 * in frame is mentioned, so the model has nothing to invent for the rest.
 */
export function buildPlainPrompt(state: RoomState, style: string, stop: CameraStop): string {
  const v = describeView(state, stop);
  const light = v.visibleWindows > 0 ? "Natural daylight comes in only through the windows described above." : "Soft, even interior light.";
  const lines = [
    `Professional architectural photograph of a ${state.name.replace(/\s*\d+$/, "").toLowerCase()}, ${style.trim() || DEFAULT_STYLE}.`,
    `Shot at eye level (about 5 feet high) with a ${lens(stop.fovDeg)}, looking into ${v.room}.`,
    v.openings.length ? `Openings in view (exactly these and no others): ${v.openings.join(" ")}` : "The walls in view are plain and solid, with no doors or windows.",
    v.items.length ? `Furniture in view (exactly these, one of each): ${v.items.join(" ")}` : "No furniture is in view.",
    "Every other wall surface is plain, solid and unbroken. Do not add any extra doors, windows, mirrors or large furniture.",
    `${light} Realistic proportions, straight vertical lines, sharp focus, true-to-scale furniture.`,
    "No people. No text, numbers, labels or watermarks anywhere in the image.",
  ];
  return lines.join("\n");
}

/** Structured prompt for models that also receive the top-down layout reference image. */
export function buildReferencePrompt(state: RoomState, style: string, stop?: CameraStop): string {
  const lines = [
    `Photorealistic interior photograph of a ${state.name.toLowerCase()}.`,
    `Style: ${style.trim() || DEFAULT_STYLE}.`,
    "Follow this room specification exactly. It is geometry that must not change:",
    formatConstraints(state),
  ];
  if (stop) {
    const v = describeView(state, stop);
    lines.push(
      `CAMERA: eye height ${n(stop.position.z)} ft at plan position (${n(stop.position.x)}, ${n(stop.position.y)}) ft, looking ${lookDirection(stop)}, horizontal field of view ${stop.fovDeg} degrees. ${stop.framing}`,
      `WHAT THE CAMERA SEES: ${v.room}.`,
      ...v.openings,
      ...v.items,
    );
  }
  lines.push("Use the attached top-down layout reference only for positions; do not draw it, labels, or any text in the photo.");
  lines.push("No people. No text or labels in the image. No extra doors or windows.");
  return lines.join("\n");
}

/** Chooses the prompt style: plain language without a reference image, structured with one. */
export function buildImagePrompt(state: RoomState, style: string, stop?: CameraStop, opts: { hasReference?: boolean } = {}): string {
  if (opts.hasReference === false && stop) return buildPlainPrompt(state, style, stop);
  return buildReferencePrompt(state, style, stop);
}
