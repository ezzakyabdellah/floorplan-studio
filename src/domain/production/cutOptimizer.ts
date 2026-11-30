import {
  defaultSawKerf,
  materialCutDemands,
  type MaterialLine,
} from "./bom";
import { feetToProjectUnits, formatLength } from "../stairs/units";
import type { ProjectState } from "../stairs/types";
import { toCsv } from "./csv";

export type CutPattern = {
  stockLength: number;
  /** True when no standard stock length fits the cut, so a custom length is needed. */
  customStock: boolean;
  cuts: Array<{ label: string; length: number }>;
  kerfWaste: number;
  offcut: number;
};

export type CutGroup = {
  id: string;
  material: string;
  stockProfile: string;
  patterns: CutPattern[];
  stockUsed: number;
  cutLengthUsed: number;
  offcutWaste: number;
  wastePercent: number;
};

export type CutOptimization = {
  kerf: number;
  groups: CutGroup[];
  totalStock: number;
  totalCut: number;
  totalWaste: number;
  totalWastePercent: number;
  /** Cuts longer than every standard stock length. They are planned on custom stock, never dropped. */
  oversizedCuts: Array<{ label: string; length: number; stockProfile: string }>;
  assumptions: string[];
};

type StockBin = {
  stockLength: number;
  customStock: boolean;
  cuts: Array<{ label: string; length: number }>;
  usedWithKerf: number;
};

function stockLengthsForProject(project: ProjectState) {
  return [8, 10, 12, 16].map((feet) =>
    feetToProjectUnits(feet, project.units),
  );
}

function optimizeMaterialGroup(
  id: string,
  lines: MaterialLine[],
  stockLengths: number[],
  kerf: number,
): CutGroup {
  const first = lines[0];
  const demands = lines
    .flatMap((line) => {
      if (
        !Number.isSafeInteger(line.quantity) ||
        line.quantity < 0 ||
        line.quantity > 100_000
      ) {
        throw new RangeError(
          `Cut quantity for "${line.item}" is outside the supported range (0–100,000).`,
        );
      }
      return Array.from({ length: line.quantity }, (_, index) => ({
        label:
          line.quantity > 1
            ? `${line.item} ${index + 1}`
            : line.item,
        length: line.cutLength as number,
      }));
    })
    .sort((a, b) => b.length - a.length);

  const bins: StockBin[] = [];
  for (const demand of demands) {
    const required = demand.length + kerf;
    const candidates = bins
      .map((bin, index) => ({
        index,
        remaining: bin.stockLength - bin.usedWithKerf,
      }))
      .filter((candidate) => candidate.remaining >= required)
      .sort(
        (a, b) =>
          (a.remaining - required) - (b.remaining - required),
      );

    let bin: StockBin;
    if (candidates.length > 0) {
      bin = bins[candidates[0].index];
    } else {
      const standard = stockLengths.find((length) => length >= required);
      bin = { stockLength: standard ?? required, customStock: standard === undefined, cuts: [], usedWithKerf: 0 };
      bins.push(bin);
    }
    bin.cuts.push(demand);
    bin.usedWithKerf += required;
  }

  const patterns = bins.map((bin) => {
    const cutLength = bin.cuts.reduce((sum, cut) => sum + cut.length, 0);
    const kerfWaste = bin.cuts.length * kerf;
    return {
      stockLength: bin.stockLength,
      customStock: bin.customStock,
      cuts: bin.cuts,
      kerfWaste,
      offcut: Math.max(0, bin.stockLength - cutLength - kerfWaste),
    };
  });
  const stockUsed = patterns.reduce((sum, pattern) => sum + pattern.stockLength, 0);
  const cutLengthUsed = patterns.reduce(
    (sum, pattern) =>
      sum + pattern.cuts.reduce((cutSum, cut) => cutSum + cut.length, 0),
    0,
  );
  const offcutWaste = patterns.reduce(
    (sum, pattern) => sum + pattern.offcut + pattern.kerfWaste,
    0,
  );

  return {
    id,
    material: first.material,
    stockProfile: first.stockProfile ?? "unclassified",
    patterns,
    stockUsed,
    cutLengthUsed,
    offcutWaste,
    wastePercent: stockUsed > 0 ? (offcutWaste / stockUsed) * 100 : 0,
  };
}

export function optimizeCutList(
  project: ProjectState,
  lines: MaterialLine[],
): CutOptimization {
  const kerf = defaultSawKerf(project.units);
  const stockLengths = stockLengthsForProject(project);
  const demands = materialCutDemands(lines);
  const grouped = new Map<string, MaterialLine[]>();
  for (const demand of demands) {
    const groupId = `${demand.stockProfile}:${demand.material}`;
    const group = grouped.get(groupId) ?? [];
    group.push(demand);
    grouped.set(groupId, group);
  }
  const groups = [...grouped.entries()].map(([id, group]) =>
    optimizeMaterialGroup(id, group, stockLengths, kerf),
  );
  const totalStock = groups.reduce((sum, group) => sum + group.stockUsed, 0);
  const totalCut = groups.reduce((sum, group) => sum + group.cutLengthUsed, 0);
  const totalWaste = groups.reduce((sum, group) => sum + group.offcutWaste, 0);
  const oversizedCuts = groups.flatMap((group) =>
    group.patterns.filter((pattern) => pattern.customStock).flatMap((pattern) => pattern.cuts.map((cut) => ({ ...cut, stockProfile: group.stockProfile }))),
  );
  return {
    kerf,
    groups,
    totalStock,
    totalCut,
    totalWaste,
    totalWastePercent: totalStock > 0 ? (totalWaste / totalStock) * 100 : 0,
    oversizedCuts,
    assumptions: [
      "Deterministic best-fit decreasing; separate stock profiles are not mixed.",
      `Saw kerf allowance: ${formatLength(kerf, project.units, project.displayUnit)} per cut.`,
      "Stringer blank lengths are geometric references; verify end-cut, bearing, and manufacturer allowances before ordering.",
      "Standard stock lengths are 8, 10, 12, and 16 ft; cuts longer than all of them are planned on custom stock and flagged.",
    ],
  };
}

/** One row per cut. Lengths are plain numbers in project units, named in the headers (`in` or `mm`). */
export function cutOptimizationCsv(result: CutOptimization, project: Pick<ProjectState, "units">): string {
  const unit = project.units === "imperial" ? "in" : "mm";
  const rows: Array<Array<string | number>> = [
    ["Stock profile", "Material", "Stock bar", `Stock length (${unit})`, "Custom stock", "Part", `Cut length (${unit})`, `Offcut (${unit})`, `Kerf (${unit})`],
  ];
  for (const group of result.groups) {
    group.patterns.forEach((pattern, index) => {
      for (const cut of pattern.cuts) {
        rows.push([group.stockProfile, group.material, index + 1, pattern.stockLength, pattern.customStock ? "yes" : "no", cut.label, cut.length, pattern.offcut, result.kerf]);
      }
    });
  }
  return toCsv(rows);
}
