import { getSceneBounds } from "../../../domain/floorplan/geometry";
import type { Vec2, Wall } from "../../../domain/floorplan/types";

/** Screen transform: screen = world * scale + (tx, ty). `scale` is pixels per foot. */
export type View = { scale: number; tx: number; ty: number };
export type Size = { width: number; height: number };

export const MIN_SCALE = 2;
export const MAX_SCALE = 240;

export const clampScale = (scale: number) => Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale));

export function fitView(walls: Wall[], size: Size, padding = 84): View | null {
  if (size.width <= 0 || size.height <= 0) return null;
  const bounds = getSceneBounds(walls);
  const raw = Math.min((size.width - padding * 2) / bounds.width, (size.height - padding * 2) / bounds.height);
  const scale = clampScale(raw);
  return { scale, tx: size.width / 2 - bounds.centerX * scale, ty: size.height / 2 - bounds.centerY * scale };
}

export function screenToWorld(view: View, x: number, y: number): Vec2 {
  return { x: (x - view.tx) / view.scale, y: (y - view.ty) / view.scale };
}

/** Zooms around a screen point so the world point under it stays put. */
export function zoomAt(view: View, factor: number, x: number, y: number): View {
  const scale = clampScale(view.scale * factor);
  const world = screenToWorld(view, x, y);
  return { scale, tx: x - world.x * scale, ty: y - world.y * scale };
}

export const wheelZoomFactor = (deltaY: number) => Math.exp(-deltaY * 0.0015);

export function pan(view: View, dx: number, dy: number): View {
  return { ...view, tx: view.tx + dx, ty: view.ty + dy };
}
