import { getWallIntervals, wallLength } from "./geometry";
import { DEFAULTS, type Opening, type Wall } from "./types";

/** A span along a wall, measured in feet from its start point. */
export type Interval = { start: number; end: number };

export type WallSegments = { solid: Interval[]; doors: Interval[]; windows: Interval[] };

const EPS = 0.01;

/** Sorts and merges touching or overlapping intervals; drops degenerate ones. */
export function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = intervals.filter((i) => i.end - i.start > EPS).sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out.at(-1);
    if (last && i.start <= last.end + EPS) last.end = Math.max(last.end, i.end);
    else out.push({ start: i.start, end: i.end });
  }
  return out;
}

/** Parts of `from` not covered by `by` (both merged and sorted). */
function subtract(from: Interval[], by: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const f of from) {
    let cursor = f.start;
    for (const b of by) {
      if (b.end <= cursor || b.start >= f.end) continue;
      if (b.start > cursor) out.push({ start: cursor, end: b.start });
      cursor = Math.max(cursor, b.end);
    }
    if (cursor < f.end) out.push({ start: cursor, end: f.end });
  }
  return out.filter((i) => i.end - i.start > EPS);
}

/**
 * Splits a wall into solid runs and door/window gaps. Openings are clamped to the wall,
 * overlapping gaps of one type merge, and where a door and window overlap the door wins.
 */
export function wallSegments(wall: Wall, openings: Opening[]): WallSegments {
  const length = wallLength(wall);
  if (length <= 0) return { solid: [], doors: [], windows: [] };
  const intervals = getWallIntervals(wall, openings);
  const doors = mergeIntervals(intervals.filter((i) => i.opening.type === "door"));
  const windows = subtract(mergeIntervals(intervals.filter((i) => i.opening.type === "window")), doors);
  const gaps = mergeIntervals([...doors, ...windows]);
  const solid = subtract([{ start: 0, end: length }], gaps);
  return { solid, doors, windows };
}

export type WallPiece = {
  kind: "solid" | "door-header" | "window-sill" | "window-header";
  /** Centre along the wall, measured from the wall midpoint. */
  x: number;
  /** Centre height above the floor. */
  y: number;
  width: number;
  height: number;
};

export type OpeningFill = { kind: "door" | "window"; x: number; y: number; width: number; height: number };

const MIN_PIECE = 0.02;
const MIN_BAND = 0.05;

/**
 * Render-ready boxes for an extruded wall: full-height solids, plus lintels (and a sill for windows)
 * above openings. Door height is 6.8 ft; windows sit 3 ft up and are 3.8 ft tall.
 */
export function wallPieces(wall: Wall, openings: Opening[]): { pieces: WallPiece[]; fills: OpeningFill[] } {
  const length = wallLength(wall);
  if (length <= 0.05) return { pieces: [], fills: [] };
  const height = Math.max(1, wall.height);
  const { solid, doors, windows } = wallSegments(wall, openings);
  const pieces: WallPiece[] = [];
  const fills: OpeningFill[] = [];
  const centre = (i: Interval) => (i.start + i.end) / 2 - length / 2;

  for (const s of solid) {
    if (s.end - s.start > MIN_PIECE) pieces.push({ kind: "solid", x: centre(s), y: height / 2, width: s.end - s.start, height });
  }

  for (const d of doors) {
    const doorHeight = Math.min(DEFAULTS.doorHeight, height);
    if (height - doorHeight > MIN_BAND) {
      pieces.push({ kind: "door-header", x: centre(d), y: doorHeight + (height - doorHeight) / 2, width: d.end - d.start, height: height - doorHeight });
    }
    fills.push({ kind: "door", x: centre(d), y: doorHeight / 2, width: d.end - d.start, height: doorHeight });
  }

  for (const w of windows) {
    const sill = Math.min(DEFAULTS.windowSill, height);
    const top = Math.min(sill + DEFAULTS.windowHeight, height);
    if (sill > MIN_BAND) pieces.push({ kind: "window-sill", x: centre(w), y: sill / 2, width: w.end - w.start, height: sill });
    if (height - top > MIN_BAND) {
      pieces.push({ kind: "window-header", x: centre(w), y: top + (height - top) / 2, width: w.end - w.start, height: height - top });
    }
    fills.push({ kind: "window", x: centre(w), y: (sill + top) / 2, width: w.end - w.start, height: Math.max(0.1, top - sill) });
  }

  return { pieces, fills };
}
