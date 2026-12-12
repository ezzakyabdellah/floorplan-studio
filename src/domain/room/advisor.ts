import { z } from "zod";
import { formatConstraints } from "./constraints";
import { itemExtents, type PlacedItem, type RoomState } from "./roomState";

export const layoutMoveSchema = z.object({
  id: z.string(),
  x: z.number().finite(),
  y: z.number().finite(),
  rotationDeg: z.number().finite().optional(),
  reason: z.string().default(""),
});

export const layoutSuggestionSchema = z.object({
  summary: z.string().default(""),
  moves: z.array(layoutMoveSchema).default([]),
  circulationNotes: z.array(z.string()).default([]),
  lighting: z.array(z.string()).default([]),
  materials: z.array(z.string()).default([]),
});
export type LayoutSuggestion = z.infer<typeof layoutSuggestionSchema>;
export type LayoutMove = z.infer<typeof layoutMoveSchema>;

export const EMPTY_SUGGESTION: LayoutSuggestion = { summary: "", moves: [], circulationNotes: [], lighting: [], materials: [] };

export const ADVISOR_SYSTEM = "You are an interior designer who improves furniture arrangements. You only reply with JSON.";

export function buildAdvisorPrompt(state: RoomState, goal?: string): string {
  return [
    "Imagine how this room could be arranged and styled better. Units are feet.",
    goal?.trim() ? `Designer goal / style: ${goal.trim()}` : "No specific goal: aim for comfortable circulation and a balanced arrangement.",
    "Rules: move or rotate only the listed furniture ids, keep every item fully inside the room, keep door approaches clear, never add or remove doors or windows, never overlap items. Moves give the new CENTER and rotation in degrees.",
    'Return JSON only: {"summary":string,"moves":[{"id":string,"x":number,"y":number,"rotationDeg":number,"reason":string}],"circulationNotes":string[],"lighting":string[],"materials":string[]}.',
    "Room state:",
    formatConstraints(state),
  ].join("\n\n");
}

export type AppliedSuggestion = { state: RoomState; applied: LayoutMove[]; rejected: { move: LayoutMove; reason: string }[] };

const SNAP_CLEARANCE = 0.1;

function overlaps(a: PlacedItem, b: PlacedItem): boolean {
  const ea = itemExtents(a);
  const eb = itemExtents(b);
  return Math.abs(a.x - b.x) < ea.hw + eb.hw && Math.abs(a.y - b.y) < ea.hd + eb.hd;
}

function blocksDoor(item: PlacedItem, state: RoomState): boolean {
  const { hw, hd } = itemExtents(item);
  return state.openings.some((o) => {
    if (o.type !== "door") return false;
    const reach = o.width / 2 + 0.8;
    return Math.abs(item.x - o.x) < hw + reach && Math.abs(item.y - o.y) < hd + reach;
  });
}

/** Validates each move against the room; legal moves are applied, the rest are reported. Never throws. */
export function applySuggestion(state: RoomState, suggestion: LayoutSuggestion): AppliedSuggestion {
  const items = state.items.map((i) => ({ ...i }));
  const applied: LayoutMove[] = [];
  const rejected: AppliedSuggestion["rejected"] = [];
  for (const move of suggestion.moves) {
    const idx = items.findIndex((i) => i.id === move.id);
    if (idx < 0) {
      rejected.push({ move, reason: "unknown item" });
      continue;
    }
    const next: PlacedItem = { ...items[idx]!, x: move.x, y: move.y, rotationDeg: move.rotationDeg ?? items[idx]!.rotationDeg };
    const { hw, hd } = itemExtents(next);
    const b = state.bounds;
    if (next.x - hw < b.minX + SNAP_CLEARANCE || next.x + hw > b.maxX - SNAP_CLEARANCE || next.y - hd < b.minY + SNAP_CLEARANCE || next.y + hd > b.maxY - SNAP_CLEARANCE) {
      rejected.push({ move, reason: "outside the room" });
    } else if (blocksDoor(next, state)) {
      rejected.push({ move, reason: "blocks a door" });
    } else if (items.some((o, i) => i !== idx && overlaps(next, o))) {
      rejected.push({ move, reason: "overlaps another item" });
    } else {
      items[idx] = next;
      applied.push(move);
    }
  }
  return { state: { ...state, items }, applied, rejected };
}
