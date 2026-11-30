import { buildMaterialManifest, type MaterialLine } from "../domain/production/bom";
import { estimateIllustrativeMaterialCost, type CostEstimate } from "../domain/production/costEstimate";
import { optimizeCutList, type CutOptimization } from "../domain/production/cutOptimizer";
import type { ProjectState } from "../domain/stairs/types";

export type ProductionPlan = { materials: MaterialLine[]; cuts: CutOptimization; cost: CostEstimate };

let cache: { design: ProjectState; plan: ProductionPlan } | null = null;

/**
 * Materials, cut plan and cost for a design, memoized on the design object: the store creates a new object on
 * every change, so this recomputes exactly when the design changes and never otherwise.
 */
export function selectProduction(design: ProjectState): ProductionPlan {
  if (cache?.design === design) return cache.plan;
  const materials = buildMaterialManifest(design);
  const plan = { materials, cuts: optimizeCutList(design, materials), cost: estimateIllustrativeMaterialCost(materials) };
  cache = { design, plan };
  return plan;
}
