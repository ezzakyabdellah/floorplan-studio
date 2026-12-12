import { critiqueFloorPlanLayout, type LayoutDiagnostic } from "./critique";
import { solveFloorPlanLayout, type RoomZone, type SemanticFloorPlan, type SolvedFloorPlan } from "./solver";

/**
 * Deterministic layout corrector. Before spending an LLM round trip, try re-assigning the zone of rooms named
 * in the critique and keep any change that strictly reduces the number of findings. Pure and bounded: at most
 * `maxSolves` solver runs (each can take a few hundred ms).
 */

export type CorrectionResult = {
  plan: SemanticFloorPlan;
  solved: SolvedFloorPlan;
  diagnostics: LayoutDiagnostic[];
  /** Human-readable list of the zone changes that were kept. */
  changes: string[];
};

const ZONES: RoomZone[] = ["front", "core", "private", "service"];

export function deterministicCorrection(
  plan: SemanticFloorPlan,
  solved: SolvedFloorPlan,
  diagnostics: LayoutDiagnostic[],
  maxSolves = 8,
): CorrectionResult | null {
  let current: CorrectionResult = { plan, solved, diagnostics, changes: [] };
  let solves = 0;

  for (let round = 0; round < 2 && current.diagnostics.length > 0 && solves < maxSolves; round += 1) {
    // Findings that name every room (area drift, not-compact) say nothing specific; try the narrow ones first.
    const narrow = [...current.diagnostics].sort((a, b) => a.roomIds.length - b.roomIds.length);
    const named = [...new Set(narrow.flatMap((diagnostic) => diagnostic.roomIds))].slice(0, 4);

    let best: CorrectionResult | null = null;
    for (const id of named) {
      const room = current.plan.rooms.find((candidate) => candidate.id === id);
      if (!room) continue;
      for (const zone of ZONES) {
        if (zone === room.zone || solves >= maxSolves) continue;
        solves += 1;
        const candidatePlan: SemanticFloorPlan = {
          ...current.plan,
          rooms: current.plan.rooms.map((r) => (r.id === id ? { ...r, zone } : r)),
        };
        const candidateSolved = solveFloorPlanLayout(candidatePlan);
        const candidateDiagnostics = critiqueFloorPlanLayout(candidatePlan, candidateSolved);
        const target = best ?? current;
        if (candidateDiagnostics.length < target.diagnostics.length) {
          best = {
            plan: candidatePlan,
            solved: candidateSolved,
            diagnostics: candidateDiagnostics,
            changes: [...current.changes, `${id}: ${room.zone} -> ${zone}`],
          };
        }
      }
    }
    if (!best) break;
    current = best;
  }

  return current.changes.length > 0 ? current : null;
}
