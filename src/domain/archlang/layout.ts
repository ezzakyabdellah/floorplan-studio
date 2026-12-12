/**
 * A small resolver for the room-placement subset of ArchLang that models actually write
 * (`at (x,y)` and `right-of|left-of|below|above ROOM [align A] [gap G]`, plus `size WxH`).
 *
 * When rooms overlap, ArchLang refuses to derive walls and gives only the room names, so a model that cannot do
 * the arithmetic repeats the same mistake. This module does the arithmetic and reports it: where each room really
 * lands, by how much rooms overlap, and which rooms actually touch (which is what a door needs).
 * It is advisory only; the compiler stays the judge.
 */

export type PlacedRoom = { id: string; x: number; y: number; w: number; h: number };
export type Overlap = { a: string; b: string; width: number; height: number };

export type LayoutReport = {
  rooms: PlacedRoom[];
  overlaps: Overlap[];
  /** Pairs of rooms that share an edge (long enough to hold a door), as `[a, b]`. */
  touching: Array<[string, string]>;
  /** Rooms the resolver could not place (unknown reference or unreadable line). */
  unplaced: string[];
};

const MIN_SHARED_MM = 600;

type Rel = "right-of" | "left-of" | "below" | "above";

function parseRoom(line: string) {
  const head = /^\s*room\s+(?:id=)?([A-Za-z_][\w-]*)/.exec(line);
  if (!head) return null;
  const size = /size\s+(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/.exec(line);
  const at = /\bat\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/.exec(line);
  const rel = /\b(right-of|left-of|below|above)\s+([A-Za-z_][\w-]*)/.exec(line);
  const align = /\balign\s+(top|middle|bottom|left|center|right)\b/.exec(line);
  const gap = /\bgap\s+(\d+(?:\.\d+)?)/.exec(line);
  return {
    id: head[1],
    w: size ? Number(size[1]) : null,
    h: size ? Number(size[2]) : null,
    at: at ? { x: Number(at[1]), y: Number(at[2]) } : null,
    rel: rel ? { kind: rel[1] as Rel, to: rel[2] } : null,
    align: align?.[1] ?? null,
    gap: gap ? Number(gap[1]) : 0,
  };
}

function place(rel: Rel, other: PlacedRoom, w: number, h: number, align: string | null, gap: number): { x: number; y: number } {
  if (rel === "right-of" || rel === "left-of") {
    const x = rel === "right-of" ? other.x + other.w + gap : other.x - gap - w;
    const y = align === "bottom" ? other.y + other.h - h : align === "middle" || align === "center" ? other.y + (other.h - h) / 2 : other.y;
    return { x, y };
  }
  const y = rel === "below" ? other.y + other.h + gap : other.y - gap - h;
  const x = align === "right" ? other.x + other.w - w : align === "center" || align === "middle" ? other.x + (other.w - w) / 2 : other.x;
  return { x, y };
}

const overlapLen = (a1: number, a2: number, b1: number, b2: number) => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));

export function resolveLayout(source: string): LayoutReport {
  // The compiler snaps sizes and positions to the plan's grid, so do the same or the numbers drift.
  const gridMatch = /^\s*grid\s+(\d+(?:\.\d+)?)/m.exec(source);
  const grid = gridMatch ? Number(gridMatch[1]) : 0;
  const snap = (value: number) => (grid > 0 ? Math.round(value / grid) * grid : value);
  const placed = new Map<string, PlacedRoom>();
  const unplaced: string[] = [];
  const pending = source.split("\n").map(parseRoom).filter((room): room is NonNullable<ReturnType<typeof parseRoom>> => room !== null);

  // Relative rooms may name a room declared later; resolve until nothing more can be placed.
  let progress = true;
  const remaining = [...pending];
  while (progress && remaining.length > 0) {
    progress = false;
    for (let i = 0; i < remaining.length; i += 1) {
      const room = remaining[i];
      if (room.w === null || room.h === null) {
        unplaced.push(room.id);
        remaining.splice(i, 1);
        i -= 1;
        continue;
      }
      let spot: { x: number; y: number } | null = room.at;
      if (!spot && room.rel) {
        const other = placed.get(room.rel.to);
        if (other) spot = place(room.rel.kind, other, snap(room.w), snap(room.h), room.align, snap(room.gap));
      }
      if (!spot) continue;
      placed.set(room.id, { id: room.id, x: snap(spot.x), y: snap(spot.y), w: snap(room.w), h: snap(room.h) });
      remaining.splice(i, 1);
      i -= 1;
      progress = true;
    }
  }
  unplaced.push(...remaining.map((room) => room.id));

  const rooms = [...placed.values()];
  const overlaps: Overlap[] = [];
  const touching: Array<[string, string]> = [];
  for (let i = 0; i < rooms.length; i += 1) {
    for (let j = i + 1; j < rooms.length; j += 1) {
      const a = rooms[i];
      const b = rooms[j];
      const width = overlapLen(a.x, a.x + a.w, b.x, b.x + b.w);
      const height = overlapLen(a.y, a.y + a.h, b.y, b.y + b.h);
      if (width > 0 && height > 0) {
        overlaps.push({ a: a.id, b: b.id, width, height });
        continue;
      }
      const verticalWall = (Math.abs(a.x + a.w - b.x) < 1 || Math.abs(b.x + b.w - a.x) < 1) && height >= MIN_SHARED_MM;
      const horizontalWall = (Math.abs(a.y + a.h - b.y) < 1 || Math.abs(b.y + b.h - a.y) < 1) && width >= MIN_SHARED_MM;
      if (verticalWall || horizontalWall) touching.push([a.id, b.id]);
    }
  }
  return { rooms, overlaps, touching, unplaced };
}

/** Plain-text layout feedback for a correction prompt; null when there is nothing useful to say. */
export function describeLayoutProblems(report: LayoutReport): string | null {
  if (report.rooms.length === 0) return null;
  const lines: string[] = [];
  if (report.overlaps.length > 0) {
    lines.push("Where each room actually lands (x and y in mm, from your source):");
    for (const room of report.rooms) lines.push(`- ${room.id}: x ${room.x}..${room.x + room.w}, y ${room.y}..${room.y + room.h}`);
    lines.push("Overlaps to remove:");
    for (const o of report.overlaps) lines.push(`- ${o.a} and ${o.b} overlap by ${o.width} x ${o.height} mm`);
  }
  if (report.touching.length > 0) {
    const neighbours = new Map<string, string[]>();
    for (const [a, b] of report.touching) {
      neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
      neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
    }
    lines.push("Rooms that touch (only these can share a door):");
    for (const room of report.rooms) lines.push(`- ${room.id}: ${(neighbours.get(room.id) ?? []).join(", ") || "(touches no room)"}`);
  }
  return lines.length > 0 ? lines.join("\n") : null;
}
