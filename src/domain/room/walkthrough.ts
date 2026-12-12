import { itemExtents, type RoomState } from "./roomState";

export const EYE_HEIGHT_FT = 5;
export const WALKTHROUGH_STOP_IDS = ["entrance", "center_pan", "window_angle", "corner_return"] as const;
export type WalkthroughStopId = (typeof WALKTHROUGH_STOP_IDS)[number];

export type Vec3 = { x: number; y: number; z: number };
/** x/y are plan coordinates in feet; z is height above the floor. */
export type CameraStop = { id: WalkthroughStopId; position: Vec3; target: Vec3; framing: string; fovDeg: number };

const INSET = 1.2;
const clampTo = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));

/** Pulls a point inside the room and away from the walls so the camera never sits in a wall. */
function inside(state: RoomState, x: number, y: number): { x: number; y: number } {
  const b = state.bounds;
  return { x: clampTo(x, b.minX + INSET, b.maxX - INSET), y: clampTo(y, b.minY + INSET, b.maxY - INSET) };
}

const CAMERA_CLEARANCE = 0.8;

function inFurniture(state: RoomState, x: number, y: number): boolean {
  return state.items.some((i) => {
    const e = itemExtents(i);
    return Math.abs(x - i.x) < e.hw + CAMERA_CLEARANCE && Math.abs(y - i.y) < e.hd + CAMERA_CLEARANCE;
  });
}

/** Moves a camera to the nearest free spot (spiral search on a 0.5 ft grid) when it would sit in furniture. */
function clearOfFurniture(state: RoomState, p: { x: number; y: number }): { x: number; y: number } {
  if (!inFurniture(state, p.x, p.y)) return p;
  for (let radius = 0.5; radius <= 20; radius += 0.5) {
    for (let a = 0; a < 16; a++) {
      const angle = (a / 16) * Math.PI * 2;
      const q = inside(state, p.x + Math.cos(angle) * radius, p.y + Math.sin(angle) * radius);
      if (!inFurniture(state, q.x, q.y)) return q;
    }
  }
  return p;
}

function centroid(state: RoomState) {
  const b = state.bounds;
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

/** Focus point for looking "into" the room: the middle of the furniture when there is some, else the room center. */
function focus(state: RoomState) {
  if (state.items.length === 0) return centroid(state);
  const xs = state.items.map((i) => i.x);
  const ys = state.items.map((i) => i.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

export function computeStops(state: RoomState): CameraStop[] {
  const c = centroid(state);
  const f = focus(state);
  const b = state.bounds;
  const doors = [...state.openings].filter((o) => o.type === "door").sort((a, z) => (a.id < z.id ? -1 : 1));
  const windows = [...state.openings].filter((o) => o.type === "window").sort((a, z) => (a.id < z.id ? -1 : 1));
  const eye = (p: { x: number; y: number }): Vec3 => {
    const q = clearOfFurniture(state, p);
    return { x: q.x, y: q.y, z: EYE_HEIGHT_FT };
  };
  const tgt = (p: { x: number; y: number }, z = 3): Vec3 => ({ x: p.x, y: p.y, z });

  const door = doors[0];
  const entryPos = door ? inside(state, door.x + (c.x - door.x) * 0.15, door.y + (c.y - door.y) * 0.15) : inside(state, b.minX, b.maxY);
  const win = windows[0];
  const winCam = win ? inside(state, c.x - (win.x - c.x) * 0.9, c.y - (win.y - c.y) * 0.9) : inside(state, b.maxX, b.maxY);
  const winTarget = win ? { x: win.x, y: win.y } : c;
  // The corner opposite the entrance, looking back at it.
  const cornerPos = inside(state, c.x - (entryPos.x - c.x) * 2, c.y - (entryPos.y - c.y) * 2);

  const itemsNote = state.items.length ? ` Keep ${state.items.map((i) => i.label).join(", ")} in frame as placed.` : "";
  return [
    { id: "entrance", position: eye(entryPos), target: tgt(f), framing: `Standing just inside the door, looking into the room.${itemsNote}`, fovDeg: 70 },
    { id: "center_pan", position: eye(c), target: tgt(f), framing: `Standing at the room center, a wide view toward the main furniture group.${itemsNote}`, fovDeg: 80 },
    { id: "window_angle", position: eye(winCam), target: tgt(winTarget), framing: win ? "Looking toward the window wall; show daylight direction and the window exactly as placed." : "No window: view the far wall at an angle.", fovDeg: 70 },
    { id: "corner_return", position: eye(cornerPos), target: tgt(entryPos), framing: `From the far corner looking back toward the entrance.${itemsNote}`, fovDeg: 75 },
  ];
}

export function cameraIssues(state: RoomState, stops: CameraStop[]): string[] {
  const issues: string[] = [];
  const b = state.bounds;
  for (const s of stops) {
    const p = s.position;
    if (p.x < b.minX || p.x > b.maxX || p.y < b.minY || p.y > b.maxY) issues.push(`Camera "${s.id}" is outside the room.`);
    else if (state.items.some((i) => {
      const e = itemExtents(i);
      return Math.abs(p.x - i.x) < e.hw && Math.abs(p.y - i.y) < e.hd;
    })) issues.push(`Camera "${s.id}" is inside a piece of furniture.`);
    if (Math.hypot(s.target.x - p.x, s.target.y - p.y) < 0.5) issues.push(`Camera "${s.id}" has no look direction.`);
  }
  return issues;
}

/** Compass-style description of the look direction, used in prompts ("toward +x"). */
export function lookDirection(s: CameraStop): string {
  const dx = s.target.x - s.position.x;
  const dy = s.target.y - s.position.y;
  const horizontal = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "toward the right side of the plan (+x)" : "toward the left side of the plan (-x)") : dy >= 0 ? "toward the bottom of the plan (+y)" : "toward the top of the plan (-y)";
  return horizontal;
}
