import { DEFAULTS, type Opening, type Wall } from "../floorplan/types";
import type { IdGenerator } from "../shared/ids";
import type { SolvedRoom } from "../layout/solver";

/**
 * Converts a compiled ArchLang plan (millimetres, +y down) into FloorPlan Studio walls and openings (feet).
 * Pure: the compiler output arrives as plain data, so this module never imports the ArchLang package.
 */

const MM_PER_FOOT = 304.8;
const MATCH_TOLERANCE_MM = 2;

export type ArchPoint = { x: number; y: number };
/** One resolved wall: a polyline (closed = loop) with the openings cut into it. */
export type ArchWall = { thickness: number; points: ArchPoint[]; closed: boolean; height?: number; openings: Array<{ at: ArchPoint; width: number }> };
/** Plan JSON opening rows; they carry the door/window kind the wall rows lack. */
export type ArchOpening = { kind: string; x: number; y: number; width: number };
export type ArchRoom = { id: string; uses?: string[]; room_type?: string; x: number; y: number; width: number; height: number; area: number };

export type ArchCompiled = { walls: ArchWall[]; openings: ArchOpening[]; rooms: ArchRoom[] };

export type ConvertedPlan = { walls: Wall[]; openings: Opening[]; rooms: SolvedRoom[] };

const toFeet = (mm: number) => mm / MM_PER_FOOT;
const round = (value: number) => Math.round(value * 1000) / 1000;

type Segment = { wallId: string; a: ArchPoint; b: ArchPoint; length: number };

function projectOnto(segment: Segment, p: ArchPoint) {
  const dx = segment.b.x - segment.a.x;
  const dy = segment.b.y - segment.a.y;
  const t = Math.max(0, Math.min(1, ((p.x - segment.a.x) * dx + (p.y - segment.a.y) * dy) / (dx * dx + dy * dy)));
  const nearest = { x: segment.a.x + dx * t, y: segment.a.y + dy * t };
  return { t, distance: Math.hypot(p.x - nearest.x, p.y - nearest.y) };
}

/** Maps an ArchLang `uses` word to the zone the layout code uses elsewhere. */
function zoneOf(type: string): SolvedRoom["zone"] {
  if (/hall|corridor|circulation|entry|stair/i.test(type)) return "core";
  if (/bed|office|study/i.test(type)) return "private";
  if (/kitchen|bath|wc|utility|storage|laundry/i.test(type)) return "service";
  return "front";
}

export function archlangToPlan(compiled: ArchCompiled, newId: IdGenerator): ConvertedPlan {
  const walls: Wall[] = [];
  const segments: Segment[] = [];

  for (const source of compiled.walls) {
    const count = source.closed ? source.points.length : source.points.length - 1;
    for (let i = 0; i < count; i += 1) {
      const a = source.points[i];
      const b = source.points[(i + 1) % source.points.length];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length === 0) continue;
      const id = newId();
      walls.push({
        id,
        x1: round(toFeet(a.x)),
        y1: round(toFeet(a.y)),
        x2: round(toFeet(b.x)),
        y2: round(toFeet(b.y)),
        thickness: round(toFeet(source.thickness)),
        height: source.height ? round(toFeet(source.height)) : DEFAULTS.wallHeight,
      });
      segments.push({ wallId: id, a, b, length });
    }
  }

  const openings: Opening[] = [];
  const seen = new Set<string>();
  for (const source of compiled.walls) {
    for (const cut of source.openings) {
      const key = `${cut.at.x},${cut.at.y},${cut.width}`;
      if (seen.has(key)) continue; // a shared wall lists the same cut once per wall
      let best: { segment: Segment; t: number; distance: number } | null = null;
      for (const segment of segments) {
        const hit = projectOnto(segment, cut.at);
        if (!best || hit.distance < best.distance) best = { segment, ...hit };
      }
      if (!best || best.distance > source.thickness) continue;
      seen.add(key);
      const row = compiled.openings.find((o) => Math.abs(o.x - cut.at.x) <= MATCH_TOLERANCE_MM && Math.abs(o.y - cut.at.y) <= MATCH_TOLERANCE_MM);
      // Windows are explicit; doors and cased openings (no leaf) both become doorways.
      openings.push({
        id: newId(),
        wallId: best.segment.wallId,
        type: row?.kind === "window" ? "window" : "door",
        positionOnWall: round(best.t),
        width: round(toFeet(cut.width)),
      });
    }
  }

  const rooms: SolvedRoom[] = compiled.rooms.map((room) => {
    const type = room.uses?.[0] ?? room.room_type ?? "room";
    return {
      id: room.id,
      type,
      zone: zoneOf(type),
      area_m2: room.area,
      x_m: room.x / 1000,
      y_m: room.y / 1000,
      width_m: room.width / 1000,
      height_m: room.height / 1000,
    };
  });

  return { walls, openings, rooms };
}
