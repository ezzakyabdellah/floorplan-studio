import type { MaterialLine } from "./bom";

export type CostEstimate = {
  currency: "USD";
  low: number;
  high: number;
  assumptions: string[];
};

/** Illustrative placeholder unit-price ranges (USD); they are not current or regional supplier prices. */
const UNIT_COST_RANGES: Record<string, [number, number]> = {
  "stringer-": [25, 70],
  treads: [12, 35],
  risers: [6, 20],
  balusters: [4, 18],
  handrail: [18, 60],
  "tread-fasteners": [0.15, 0.6],
  "landing-frames": [18, 45],
  "spiral-center-post": [100, 450],
  "ladder-assembly": [120, 900],
  "ladder-inspection-tags": [3, 20],
};

export const COST_ASSUMPTIONS = [
  "Broad illustrative U.S. planning ranges only; replace with local supplier quotes.",
  "Excludes tax, delivery, labor, finish, waste, concrete, engineered hardware, permits, and site-specific design.",
  "Quantities are preliminary and may not capture every required component or cut allowance.",
] as const;

/** Lines without a known price range contribute nothing. */
export function unitPriceRange(line: Pick<MaterialLine, "id">): [number, number] {
  const entry = Object.entries(UNIT_COST_RANGES).find(([key]) => line.id.startsWith(key));
  return entry?.[1] ?? [0, 0];
}

/** low/high = Σ unit price range × quantity, rounded to whole dollars. An illustrative planning range, never a quote. */
export function estimateIllustrativeMaterialCost(lines: MaterialLine[]): CostEstimate {
  const [low, high] = lines.reduce(
    ([lo, hi], line): [number, number] => {
      const [unitLow, unitHigh] = unitPriceRange(line);
      return [lo + unitLow * line.quantity, hi + unitHigh * line.quantity];
    },
    [0, 0] as [number, number],
  );
  return { currency: "USD", low: Math.round(low), high: Math.round(high), assumptions: [...COST_ASSUMPTIONS] };
}
