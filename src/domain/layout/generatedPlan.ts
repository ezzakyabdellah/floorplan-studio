import { parseJson, parseMergedPlanWithEntranceFallback } from "./semanticPlan.schema";
import { type Opening, type Wall } from "../floorplan/types";
import { solveFloorPlanLayout, validateSemanticFloorPlan, type SemanticFloorPlan, type SolvedFloorPlan, type SolvedRoom } from "./solver";
import { critiqueFloorPlanLayout, type LayoutDiagnostic } from "./critique";

export type GeneratedFloorPlan = {
  name: string;
  walls: Wall[];
  openings: Opening[];
  rooms: SolvedRoom[];
  warnings: string[];
  /** The plan the layout was solved from (links, window counts); lets other engines redraw it. */
  semantic?: SemanticFloorPlan;
};

export function makeGeneratedPlan(
  solved: SolvedFloorPlan,
  warnings: string[] = [],
  semantic?: SemanticFloorPlan,
): GeneratedFloorPlan {
  return {
    name: "AI Generated Floor Plan",
    rooms: solved.rooms,
    walls: solved.walls,
    openings: solved.openings,
    warnings: [...solved.warnings, ...warnings],
    ...(semantic ? { semantic } : {}),
  };
}

export function solveWithoutRepair(plan: SemanticFloorPlan, warnings: string[] = []) {
  const solved = solveFloorPlanLayout(plan);
  const diagnostics = critiqueFloorPlanLayout(plan, solved);
  logDiagnostics(diagnostics);
  return makeGeneratedPlan(solved, [
    ...warnings,
    ...diagnostics.map((diagnostic) => diagnostic.message),
  ]);
}

export function parseGeneratedFloorPlan(text: string): GeneratedFloorPlan {
  try {
    const plan = validateSemanticFloorPlan(parseJson(text, "semantic floor plan"));
    return solveWithoutRepair(plan);
  } catch (error) {
    console.error("[Floor plan parsing]", error);
    throw error;
  }
}

export function parsePastedFloorPlan(text: string): GeneratedFloorPlan {
  try {
    const parsed = parseMergedPlanWithEntranceFallback(text);
    return solveWithoutRepair(parsed.plan, parsed.warnings);
  } catch (error) {
    console.error("[Floor plan paste]", error);
    throw error;
  }
}

export function logDiagnostics(diagnostics: LayoutDiagnostic[]) {
  for (const diagnostic of diagnostics) {
    console.warn(`[Floor plan critique:${diagnostic.code}] ${diagnostic.message}`);
  }
}
