import type { SemanticFloorPlan, SolvedRoom } from "../layout/solver";

/**
 * Writes ArchLang source from a solved layout. The solver already placed every room without overlap, so the
 * source uses absolute positions and no model arithmetic: ArchLang's compiler then derives the walls and checks
 * the plan (reachability, openings on walls, lint) independently of the solver.
 */

export type EmitResult = { ok: true; source: string; notes: string[] } | { ok: false; reason: string };

type Edge = "top" | "bottom" | "left" | "right";
const EPS_MM = 1;
const WINDOW_MAX_MM = 1500;
const WINDOW_MARGIN_MM = 400;
const DOOR_WIDTH_MM = 900;
const INNER_DOOR_MM = 800;
const MIN_DOOR_MM = 600;

type Rect = { id: string; x: number; y: number; w: number; h: number; room: SolvedRoom };

const mm = (metres: number) => Math.round(metres * 1000);

/** ArchLang ids: letters, digits and underscores, starting with a letter. Unique within the plan. */
function makeIds(rooms: SolvedRoom[]): Map<string, string> {
  const used = new Set<string>();
  const out = new Map<string, string>();
  for (const room of rooms) {
    let id = room.id.replace(/[^A-Za-z0-9_]/g, "_");
    if (!/^[A-Za-z]/.test(id)) id = `r_${id}`;
    let candidate = id;
    for (let n = 2; used.has(candidate); n += 1) candidate = `${id}_${n}`;
    used.add(candidate);
    out.set(room.id, candidate);
  }
  return out;
}

/** ArchLang `uses` word for a room type, or null when it has no equivalent. */
export function usesWord(type: string): string | null {
  const t = type.toLowerCase();
  if (/bath|shower/.test(t)) return "bath";
  if (/toilet|\bwc\b/.test(t)) return "wc";
  if (/bed/.test(t)) return "bedroom";
  if (/kitchen/.test(t)) return "kitchen";
  if (/dining/.test(t)) return "dining";
  if (/living|lounge|family/.test(t)) return "living";
  if (/hall|corridor|passage|landing|circulation/.test(t)) return "hall";
  if (/entry|entrance|foyer|vestibule/.test(t)) return "entry";
  if (/office|study/.test(t)) return "office";
  if (/laundry|utility/.test(t)) return "utility";
  if (/storage|closet|wardrobe|pantry/.test(t)) return "storage";
  if (/garage/.test(t)) return "garage";
  return null;
}

/** True when no other room touches any part of this edge, so a wall run there is purely exterior. */
function isFullyExterior(rect: Rect, edge: Edge, all: Rect[]): boolean {
  for (const other of all) {
    if (other === rect) continue;
    if (edge === "top" && Math.abs(other.y + other.h - rect.y) <= EPS_MM && other.x < rect.x + rect.w - EPS_MM && other.x + other.w > rect.x + EPS_MM) return false;
    if (edge === "bottom" && Math.abs(other.y - (rect.y + rect.h)) <= EPS_MM && other.x < rect.x + rect.w - EPS_MM && other.x + other.w > rect.x + EPS_MM) return false;
    if (edge === "left" && Math.abs(other.x + other.w - rect.x) <= EPS_MM && other.y < rect.y + rect.h - EPS_MM && other.y + other.h > rect.y + EPS_MM) return false;
    if (edge === "right" && Math.abs(other.x - (rect.x + rect.w)) <= EPS_MM && other.y < rect.y + rect.h - EPS_MM && other.y + other.h > rect.y + EPS_MM) return false;
  }
  return true;
}

const edgeLength = (rect: Rect, edge: Edge) => (edge === "top" || edge === "bottom" ? rect.w : rect.h);

/** Two rooms share a wall segment long enough for a door. */
function sharedLength(a: Rect, b: Rect): number {
  const overlap = (a1: number, a2: number, b1: number, b2: number) => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
  if (Math.abs(a.x + a.w - b.x) <= EPS_MM || Math.abs(b.x + b.w - a.x) <= EPS_MM) return overlap(a.y, a.y + a.h, b.y, b.y + b.h);
  if (Math.abs(a.y + a.h - b.y) <= EPS_MM || Math.abs(b.y + b.h - a.y) <= EPS_MM) return overlap(a.x, a.x + a.w, b.x, b.x + b.w);
  return 0;
}

export function emitArchlang(rooms: SolvedRoom[], semantic: SemanticFloorPlan, title = "Generated plan"): EmitResult {
  if (rooms.length === 0) return { ok: false, reason: "There are no rooms to draw." };

  // Shift so the plan's top-left is the origin; ArchLang coordinates are non-negative millimetres.
  const minX = Math.min(...rooms.map((r) => r.x_m));
  const minY = Math.min(...rooms.map((r) => r.y_m));
  const ids = makeIds(rooms);
  const rects: Rect[] = rooms.map((room) => ({
    id: ids.get(room.id)!,
    x: mm(room.x_m - minX),
    y: mm(room.y_m - minY),
    w: mm(room.width_m),
    h: mm(room.height_m),
    room,
  }));
  const byRoomId = new Map(rects.map((rect) => [rect.room.id, rect]));
  const notes: string[] = [];

  const lines: string[] = [`plan "${title.replace(/"/g, "'")}" {`, "  units mm", "  grid 100"];
  for (const rect of rects) {
    const uses = usesWord(rect.room.type);
    lines.push(`  room id=${rect.id} at (${rect.x},${rect.y}) size ${rect.w}x${rect.h}${uses ? ` uses ${uses}` : ""}`);
  }

  const opens = semantic.links.filter((link) => link.connection !== "door");
  const doors = semantic.links.filter((link) => link.connection === "door");
  const openClause = opens
    .filter((link) => {
      const a = byRoomId.get(link.from);
      const b = byRoomId.get(link.to);
      return a && b && sharedLength(a, b) > INNER_DOOR_MM;
    })
    .map((link) => `open between ${byRoomId.get(link.from)!.id} and ${byRoomId.get(link.to)!.id}`);
  lines.push(openClause.length > 0 ? `  walls from rooms exterior 200 partition 100 { ${openClause.join(" ")} }` : "  walls from rooms exterior 200 partition 100");

  // Entrance: a door on a fully exterior edge of the entrance room (prefer the longest, then top/left).
  const entrance = byRoomId.get(semantic.entrance_room);
  if (!entrance) return { ok: false, reason: `Entrance room "${semantic.entrance_room}" was not solved.` };
  const edges: Edge[] = ["top", "left", "bottom", "right"];
  const entranceEdge = edges
    .filter((edge) => isFullyExterior(entrance, edge, rects) && edgeLength(entrance, edge) >= DOOR_WIDTH_MM + 2 * WINDOW_MARGIN_MM)
    .sort((a, b) => edgeLength(entrance, b) - edgeLength(entrance, a))[0];
  if (!entranceEdge) return { ok: false, reason: `Entrance room "${entrance.room.id}" has no free exterior wall for the front door.` };
  lines.push(`  door on ${entrance.id}.${entranceEdge} at center width ${DOOR_WIDTH_MM} swing into ${entrance.id}`);

  const usedEdges = new Set<string>([`${entrance.id}.${entranceEdge}`]);

  // Interior doors, one per door link whose rooms actually share a wall.
  for (const link of doors) {
    const a = byRoomId.get(link.from);
    const b = byRoomId.get(link.to);
    if (!a || !b) continue;
    // A narrow shared wall gets a narrower door (never under 600 mm). ArchLang needs 100 mm of wall beyond each jamb, plus half the wall that meets it.
    const width = Math.min(INNER_DOOR_MM, Math.floor((sharedLength(a, b) - 400) / 100) * 100);
    if (width < MIN_DOOR_MM) {
      notes.push(`No wall long enough for a door between "${link.from}" and "${link.to}".`);
      continue;
    }
    lines.push(`  door between ${a.id} and ${b.id} at center width ${width} swing into ${b.id}`);
  }

  // Windows: one per fully exterior edge, longest edges first, up to the room's window count.
  for (const room of semantic.rooms) {
    const rect = byRoomId.get(room.id);
    if (!rect || room.windows <= 0) continue;
    const candidates = edges
      .filter((edge) => !usedEdges.has(`${rect.id}.${edge}`) && isFullyExterior(rect, edge, rects) && edgeLength(rect, edge) >= 2 * WINDOW_MARGIN_MM + 600)
      .sort((a, b) => edgeLength(rect, b) - edgeLength(rect, a))
      .slice(0, room.windows);
    if (candidates.length < room.windows) notes.push(`Room "${room.id}" fits ${candidates.length} of ${room.windows} windows on its exterior walls.`);
    for (const edge of candidates) {
      const width = Math.min(WINDOW_MAX_MM, edgeLength(rect, edge) - 2 * WINDOW_MARGIN_MM);
      lines.push(`  window on ${rect.id}.${edge} width ${Math.floor(width / 100) * 100}`);
    }
  }

  lines.push("}");
  return { ok: true, source: lines.join("\n"), notes };
}
