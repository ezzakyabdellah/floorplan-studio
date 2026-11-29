export const MIN_FURNITURE_SCALE_FACTOR = 0.1;
export const MAX_FURNITURE_SCALE_FACTOR = 3;

export function normalizeFurnitureScaleFactor(factor: number): number {
  if (!Number.isFinite(factor)) return 1;
  return Math.max(MIN_FURNITURE_SCALE_FACTOR, Math.min(MAX_FURNITURE_SCALE_FACTOR, factor));
}
