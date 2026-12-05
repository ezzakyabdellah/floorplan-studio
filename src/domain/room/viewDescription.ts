import { itemExtents, type PlacedItem, type RoomOpening, type RoomState } from "./roomState";
import type { CameraStop } from "./walkthrough";

/**
 * Turns plan coordinates into what one camera can see ("on the left wall, midway along the room"), so a
 * text-only image model gets plain-language placement instead of numbers it cannot use. Pure and deterministic.
 */

type Vec = { x: number; y: number };
const norm = (v: Vec): Vec => {
  const l = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / l, y: v.y / l };
};
const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;
const whole = (v: number) => String(Math.max(1, Math.round(v)));

export type ViewFrame = { d: Vec; right: Vec; fov: number; farDist: number; leftDist: number; rightDist: number };

/** Distance from `p` along unit direction `dir` to the room's bounding box. */
function rayToBounds(state: RoomState, p: Vec, dir: Vec): number {
  const b = state.bounds;
  const hits: number[] = [];
  if (dir.x > 1e-6) hits.push((b.maxX - p.x) / dir.x);
  if (dir.x < -1e-6) hits.push((b.minX - p.x) / dir.x);
  if (dir.y > 1e-6) hits.push((b.maxY - p.y) / dir.y);
  if (dir.y < -1e-6) hits.push((b.minY - p.y) / dir.y);
  const positive = hits.filter((h) => h > 0);
  return positive.length ? Math.min(...positive) : 0;
}

export function viewFrame(state: RoomState, stop: CameraStop): ViewFrame {
  const p = { x: stop.position.x, y: stop.position.y };
  const d = norm({ x: stop.target.x - p.x, y: stop.target.y - p.y });
  // Plan y points down, so the viewer's right-hand side is d rotated clockwise on the page.
  const right = { x: -d.y, y: d.x };
  return {
    d,
    right,
    fov: stop.fovDeg,
    farDist: rayToBounds(state, p, d),
    leftDist: rayToBounds(state, p, { x: -right.x, y: -right.y }),
    rightDist: rayToBounds(state, p, right),
  };
}

function place(stop: CameraStop, f: ViewFrame, x: number, y: number) {
  const v = { x: x - stop.position.x, y: y - stop.position.y };
  const forward = dot(v, f.d);
  const lateral = dot(v, f.right);
  const bearing = (Math.atan2(lateral, forward) * 180) / Math.PI;
  return { forward, lateral, bearing, frac: bearing / (f.fov / 2) };
}

const horizontal = (frac: number) =>
  frac < -0.65 ? "at the far left of the frame" : frac < -0.2 ? "left of center" : frac <= 0.2 ? "in the center of the frame" : frac <= 0.65 ? "right of center" : "at the far right of the frame";

const depthWord = (forward: number, far: number) => {
  const r = far > 0 ? forward / far : 0;
  return r < 0.3 ? "in the foreground" : r < 0.65 ? "in the middle distance" : "toward the back of the room";
};

const widthWord = (type: RoomOpening["type"], w: number) =>
  type === "door" ? (w < 2.6 ? "narrow door" : w > 3.6 ? "wide double door" : "standard door") : w < 2.5 ? "small window" : w > 4.6 ? "wide window" : "standard window";

/** Which wall of the view an opening is on: across from the camera, beside it, or behind it. */
function wallRelation(state: RoomState, f: ViewFrame, o: RoomOpening, toCamera: Vec, forward: number, lateral: number): "far" | "left" | "right" | "behind" {
  if (forward < 0) return "behind";
  const wall = state.walls.find((w) => w.id === o.wallId);
  if (!wall) return "far";
  const w = norm({ x: wall.x2 - wall.x1, y: wall.y2 - wall.y1 });
  // The wall's face that looks into the room points toward the camera; how squarely it faces the lens
  // decides "far wall" (works for oblique cameras too) versus a side wall.
  const n = { x: -w.y, y: w.x };
  const side = dot(n, toCamera) >= 0 ? 1 : -1;
  const facing = dot({ x: n.x * side, y: n.y * side }, { x: -f.d.x, y: -f.d.y });
  if (facing >= 0.6) return "far";
  return lateral < 0 ? "left" : "right";
}

export type ViewDescription = {
  /** Room shape and the distances the camera sees. */
  room: string;
  openings: string[];
  items: string[];
  visibleWindows: number;
  visibleDoors: number;
};

const isVisible = (bearing: number, forward: number, fov: number, margin = 6) => forward > 0.5 && Math.abs(bearing) <= fov / 2 + margin;

/** Up to two room sides an item is pushed against, named relative to the view (empty when it stands free). */
function againstWalls(state: RoomState, f: ViewFrame, i: PlacedItem): string[] {
  const { hw, hd } = itemExtents(i);
  const b = state.bounds;
  const sides: Array<{ gap: number; n: Vec }> = [
    { gap: i.x - hw - b.minX, n: { x: -1, y: 0 } },
    { gap: b.maxX - (i.x + hw), n: { x: 1, y: 0 } },
    { gap: i.y - hd - b.minY, n: { x: 0, y: -1 } },
    { gap: b.maxY - (i.y + hd), n: { x: 0, y: 1 } },
  ].filter((s) => s.gap < 1.2);
  const name = (n: Vec) => {
    const ahead = dot(n, f.d);
    if (ahead > 0.7) return "far wall";
    if (ahead < -0.7) return "wall behind the camera";
    return dot(n, f.right) < 0 ? "left wall" : "right wall";
  };
  // The wall across from the camera is the most useful anchor, so it comes first; then the tightest gap.
  const rank = (s: { gap: number; n: Vec }) => (Math.abs(dot(s.n, f.d)) > 0.7 ? 0 : 1);
  return sides
    .sort((a, c) => rank(a) - rank(c) || a.gap - c.gap)
    .slice(0, 2)
    .map((s) => name(s.n));
}

export function describeView(state: RoomState, stop: CameraStop): ViewDescription {
  const f = viewFrame(state, stop);
  const width = f.leftDist + f.rightDist;
  const longest = Math.max(f.farDist, width);
  const shortest = Math.max(0.1, Math.min(f.farDist, width));
  const shape = longest / shortest > 1.8 ? "long, narrow" : longest / shortest < 1.25 ? "nearly square" : "rectangular";
  const room = `a ${shape} room about ${whole(f.farDist)} feet from the camera to the far wall and about ${whole(width)} feet wide, ceiling height ${whole(state.wallHeight)} feet`;

  const openings: string[] = [];
  let visibleWindows = 0;
  let visibleDoors = 0;
  const sorted = [...state.openings].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const o of sorted) {
    const p = place(stop, f, o.x, o.y);
    const rel = wallRelation(state, f, o, { x: stop.position.x - o.x, y: stop.position.y - o.y }, p.forward, p.lateral);
    if (rel === "behind" || !isVisible(p.bearing, p.forward, f.fov)) continue;
    const what = widthWord(o.type, o.width);
    const article = /^[aeiou]/.test(what) ? "an" : "a";
    if (o.type === "window") visibleWindows++;
    else visibleDoors++;
    openings.push(
      rel === "far"
        ? `On the far wall, ${horizontal(p.frac)}: ${article} ${what}.`
        : `On the ${rel} wall, ${depthWord(p.forward, f.farDist).replace("toward the back of the room", "near the far end")}: ${article} ${what}.`,
    );
  }

  const items: string[] = [];
  for (const i of [...state.items].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const p = place(stop, f, i.x, i.y);
    if (!isVisible(p.bearing, p.forward, f.fov)) continue;
    const walls = againstWalls(state, f, i);
    const size = Math.max(i.width, i.depth);
    items.push(`A ${i.label.toLowerCase()} about ${whole(size)} feet long, ${horizontal(p.frac)}, ${depthWord(p.forward, f.farDist)}${walls.length ? `, pushed against the ${walls.join(" and the ")}` : ""}.`);
  }
  return { room, openings, items, visibleWindows, visibleDoors };
}
