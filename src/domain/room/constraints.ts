import { itemExtents, type RoomState } from "./roomState";

/**
 * Deterministic constraint block shared by the advisor and the image prompts. Ordering is fixed (by id) and numbers
 * are rounded, so equal state always produces byte-equal text (this is also the cache key input).
 */

const n = (v: number) => (Math.round(v * 10) / 10).toFixed(1);
const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function describeRoomSize(state: RoomState): string {
  const w = state.bounds.maxX - state.bounds.minX;
  const d = state.bounds.maxY - state.bounds.minY;
  return `${n(w)} ft wide (x) by ${n(d)} ft deep (y), ${n(state.wallHeight)} ft ceiling`;
}

export function formatOpenings(state: RoomState): string[] {
  const openings = [...state.openings].sort(byId);
  if (openings.length === 0) return ["- none"];
  return openings.map((o) => `- ${o.type} ${o.id}: center (${n(o.x)}, ${n(o.y)}) ft, width ${n(o.width)} ft, wall ${o.wallId}`);
}

export function formatItems(state: RoomState): string[] {
  const items = [...state.items].sort(byId);
  if (items.length === 0) return ["- none"];
  return items.map((i) => {
    const { hw, hd } = itemExtents(i);
    const notes = i.styleNotes.trim() ? `; style: ${i.styleNotes.trim()}` : "";
    return `- ${i.id} "${i.label}" (${i.category}): center (${n(i.x)}, ${n(i.y)}) ft, ${n(i.width)} x ${n(i.depth)} ft, rotation ${n(i.rotationDeg)} deg, occupies x ${n(i.x - hw)}..${n(i.x + hw)}, y ${n(i.y - hd)}..${n(i.y + hd)}${notes}`;
  });
}

export function formatConstraints(state: RoomState): string {
  const mustAppear = [...state.items].filter((i) => i.mustAppear).sort(byId);
  return [
    `ROOM: ${state.name}, ${describeRoomSize(state)}. Axes: x to the right, y toward the bottom of the plan.`,
    "FIXED_OPENINGS (exactly these, nowhere else):",
    ...formatOpenings(state),
    "SOLID_WALLS: every wall surface not listed in FIXED_OPENINGS is solid. Do not add, move, resize or remove any door or window.",
    "PLACED_FURNITURE:",
    ...formatItems(state),
    `MUST_APPEAR: ${mustAppear.length === 0 ? "none" : mustAppear.map((i) => `${i.label} (${i.id})`).join(", ")}. Each must be visible in the position given, with no extra copies and no unlisted large furniture.`,
  ].join("\n");
}
