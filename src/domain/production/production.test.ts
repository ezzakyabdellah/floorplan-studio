import { describe, expect, it } from "vitest";
import { applyParametersPatch, createDefaultProjectState } from "../stairs/normalize";
import type { EngineeringUnits, ProjectState, StairParameters, StairStyle } from "../stairs/types";
import { calculateStairGeometry } from "../stairs/stairGeometry";
import { buildMaterialManifest, defaultSawKerf, materialCutDemands, materialManifestCsv, type MaterialLine } from "./bom";
import { COST_ASSUMPTIONS, estimateIllustrativeMaterialCost, unitPriceRange } from "./costEstimate";
import { cutOptimizationCsv, optimizeCutList } from "./cutOptimizer";
import { toCsv } from "./csv";

const design = (stairParams: Partial<StairParameters> = {}, units: EngineeringUnits = "imperial"): ProjectState =>
  applyParametersPatch(createDefaultProjectState(units), { stairParams });
const line = (over: Partial<MaterialLine>): MaterialLine => ({ id: "x", item: "Part", material: "wood", quantity: 1, unit: "pcs", cutLength: 10, stockProfile: "2x4", detail: "", ...over });

describe("deterministic material manifest", () => {
  it("creates stair quantities and explicit geometric stringer references", () => {
    const project = createDefaultProjectState();
    const manifest = buildMaterialManifest(project);
    expect(manifest.find((l) => l.id === "treads")?.quantity).toBe(project.calculatedMetrics.treadCount);
    expect(manifest.find((l) => l.id === "risers")?.quantity).toBe(project.calculatedMetrics.stepCount);
    expect(manifest.filter((l) => l.id.startsWith("stringer-"))).toHaveLength(2);
    expect(manifest.find((l) => l.id === "stringer-1")?.detail).toContain("geometric");
  });

  it("switches to a commercial ladder manifest for ladder projects", () => {
    const project = { ...createDefaultProjectState(), projectType: "ladder" as const };
    expect(buildMaterialManifest(project).map((l) => l.id)).toEqual(["ladder-assembly", "ladder-inspection-tags"]);
  });

  it("straight and spiral stairs get 2 stringers; L and U get 4, split by the documented rule", () => {
    for (const style of ["straight", "spiral"] as StairStyle[]) {
      const stringers = buildMaterialManifest(design({ style })).filter((l) => l.id.startsWith("stringer-"));
      expect(stringers).toHaveLength(2);
      expect(stringers[0].cutLength).toBe(stringers[1].cutLength);
    }
    for (const style of ["l-shaped", "u-shaped"] as StairStyle[]) {
      const project = design({ style });
      const g = calculateStairGeometry(project.stairParams, "imperial");
      const stringers = buildMaterialManifest(project).filter((l) => l.id.startsWith("stringer-"));
      expect(stringers).toHaveLength(4);
      // 14 risers / 13 treads split 7+7 risers and 7+6 treads: pairs of equal stringers.
      const firstRun = (g.totalWalkingRun * 7) / 13;
      const secondRun = (g.totalWalkingRun * 6) / 13;
      const firstRise = (project.stairParams.totalRise * 7) / 14;
      expect(stringers[0].cutLength).toBe(stringers[1].cutLength);
      expect(stringers[2].cutLength).toBe(stringers[3].cutLength);
      expect(stringers[0].cutLength).toBeCloseTo(Math.hypot(firstRun, firstRise), 1);
      expect(stringers[2].cutLength).toBeCloseTo(Math.hypot(secondRun, project.stairParams.totalRise - firstRise), 1);
      expect(stringers[0].stockProfile).toBe("2x12");
    }
  });

  it("adds style-specific parts: landing frames for L/U, a centre post for spirals", () => {
    const ids = (style: StairStyle) => buildMaterialManifest(design({ style })).map((l) => l.id);
    expect(ids("l-shaped")).toContain("landing-frames");
    expect(ids("u-shaped")).toContain("landing-frames");
    expect(ids("straight")).not.toContain("landing-frames");
    expect(ids("spiral")).toContain("spiral-center-post");
    expect(ids("straight")).not.toContain("spiral-center-post");
  });

  it("takes quantities and cut references from the design", () => {
    const project = design({ width: 42 });
    const m = buildMaterialManifest(project);
    expect(m.find((l) => l.id === "treads")).toMatchObject({ cutLength: 42, stockProfile: "2x10", quantity: 13 });
    expect(m.find((l) => l.id === "risers")).toMatchObject({ cutLength: 42, stockProfile: "1x8", quantity: 14 });
    expect(m.find((l) => l.id === "tread-fasteners")?.quantity).toBe(13 * 4);
    expect(m.find((l) => l.id === "handrail")?.cutLength).toBe(project.calculatedMetrics.balusterRailRun);
    expect(m.find((l) => l.id === "balusters")).toMatchObject({ quantity: project.calculatedMetrics.balusterCount, cutLength: null });
  });

  it("only lines with both a cut length and a stock profile are cut demands", () => {
    const demands = materialCutDemands(buildMaterialManifest(createDefaultProjectState()));
    expect(demands.map((l) => l.id)).toEqual(["stringer-1", "stringer-2", "treads", "risers", "handrail"]);
  });

  it("the saw kerf is 1/8 in or 3 mm", () => {
    expect(defaultSawKerf("imperial")).toBe(0.125);
    expect(defaultSawKerf("metric")).toBe(3);
  });
});

describe("CSV", () => {
  it("quotes every cell, doubles embedded quotes, and separates rows with CRLF", () => {
    expect(toCsv([["a", 'b"c', 3], ["line\nbreak", "x,y", ""]])).toBe('"a","b""c","3"\r\n"line\nbreak","x,y",""');
    expect(toCsv([])).toBe("");
  });

  it("exports quoted manifest cells with escaped quotes", () => {
    const csv = materialManifestCsv([line({ item: 'Tread "A"', cutLength: null, stockProfile: null, detail: "field, check" })], "imperial");
    expect(csv).toContain('"Tread ""A"""');
    expect(csv).toContain('"field, check"');
    expect(csv.split("\r\n")).toHaveLength(2);
  });

  it("has a stable header with the project unit named, and numbers rather than formatted lengths", () => {
    const imperialCsv = materialManifestCsv(buildMaterialManifest(createDefaultProjectState()), "imperial").split("\r\n");
    expect(imperialCsv[0]).toBe('"Item","Material","Quantity","Unit","Cut length (in)","Stock profile","Notes"');
    expect(imperialCsv[1]).toMatch(/^"stairs?|^"straight stair stringer","Structural lumber[^"]*","1","pcs","\d+(\.\d+)?","2x12"/);
    const metricCsv = materialManifestCsv(buildMaterialManifest(createDefaultProjectState("metric")), "metric").split("\r\n");
    expect(metricCsv[0]).toContain('"Cut length (mm)"');
    expect(metricCsv.every((row) => !row.includes(" mm\""))).toBe(true);
  });
});

describe("deterministic stock cut optimizer", () => {
  it("covers every eligible BOM cut and accounts for kerf and offcut", () => {
    const project = createDefaultProjectState();
    const lines = buildMaterialManifest(project);
    const result = optimizeCutList(project, lines);
    const expected = lines.filter((l) => l.cutLength !== null && l.stockProfile !== null).reduce((sum, l) => sum + l.quantity, 0);
    const actual = result.groups.flatMap((g) => g.patterns).reduce((sum, p) => sum + p.cuts.length, 0);
    expect(actual).toBe(expected);
    expect(result.totalStock).toBeCloseTo(result.totalCut + result.totalWaste, 6);
    expect(result.groups.every((g) => g.patterns.every((p) => p.cuts.reduce((s, c) => s + c.length, 0) + p.kerfWaste <= p.stockLength + 1e-8))).toBe(true);
  });

  it("groups by stock profile and material, never mixing profiles", () => {
    const result = optimizeCutList(createDefaultProjectState(), buildMaterialManifest(createDefaultProjectState()));
    expect(result.groups.map((g) => g.id)).toEqual([
      "2x12:Structural lumber; species/grade by design",
      "2x10:Tread stock; species/grade by design",
      "1x8:Riser stock",
      "2x4:Handrail stock",
    ]);
  });

  it("is deterministic: the same input gives the same patterns in the same order", () => {
    const project = design({ style: "u-shaped" });
    const lines = buildMaterialManifest(project);
    expect(JSON.stringify(optimizeCutList(project, lines))).toBe(JSON.stringify(optimizeCutList(project, lines)));
  });

  it("packs best-fit decreasing and charges one kerf per cut", () => {
    const project = createDefaultProjectState();
    const kerf = defaultSawKerf("imperial");
    // 8 ft stock = 96 in. Three 40 in parts need 3*(40+0.125) = 120.375: two fit in one 96 in bar (80.25), one spills over.
    const result = optimizeCutList(project, [line({ quantity: 3, cutLength: 40, item: "Brace" })]);
    const [group] = result.groups;
    expect(group.patterns.map((p) => p.cuts.length)).toEqual([2, 1]);
    expect(group.patterns[0]).toMatchObject({ stockLength: 96, kerfWaste: 2 * kerf, customStock: false });
    expect(group.patterns[0].offcut).toBeCloseTo(96 - 80 - 2 * kerf, 6);
    expect(group.patterns[0].cuts.map((c) => c.label)).toEqual(["Brace 1", "Brace 2"]);
    expect(group.stockUsed).toBe(group.patterns.reduce((s, p) => s + p.stockLength, 0));
  });

  it("picks the smallest standard stock that fits each new bar", () => {
    const result = optimizeCutList(createDefaultProjectState(), [line({ cutLength: 100, quantity: 1 }), line({ id: "y", item: "Other", cutLength: 150, quantity: 1, stockProfile: "2x6" })]);
    expect(result.groups.find((g) => g.stockProfile === "2x4")?.patterns[0].stockLength).toBe(120); // 10 ft
    expect(result.groups.find((g) => g.stockProfile === "2x6")?.patterns[0].stockLength).toBe(192); // 16 ft
  });

  it("reports a cut longer than every stock length, in both unit systems, instead of dropping it", () => {
    for (const units of ["imperial", "metric"] as const) {
      const project = design({ totalRise: units === "imperial" ? 300 : 7620, totalRun: units === "imperial" ? 400 : 10160 }, units);
      const lines = buildMaterialManifest(project);
      const result = optimizeCutList(project, lines);
      const labels = result.oversizedCuts.map((c) => c.label.toLowerCase());
      expect(labels.filter((l) => l.includes("stringer"))).toHaveLength(2); // both stringers (and the long handrail)
      expect(labels.some((l) => l.includes("handrail"))).toBe(true);
      for (const cut of result.oversizedCuts) {
        expect(cut.length).toBeGreaterThan(units === "imperial" ? 192 : 4877); // longer than the 16 ft stock
        const pattern = result.groups.flatMap((g) => g.patterns).find((p) => p.cuts.some((c) => c.label === cut.label))!;
        expect(pattern.customStock).toBe(true);
        expect(pattern.stockLength).toBeGreaterThanOrEqual(cut.length + result.kerf);
      }
      const total = result.groups.flatMap((g) => g.patterns).reduce((n, p) => n + p.cuts.length, 0);
      expect(total).toBe(lines.filter((l) => l.cutLength !== null && l.stockProfile !== null).reduce((n, l) => n + l.quantity, 0));
      expect(optimizeCutList(createDefaultProjectState(), buildMaterialManifest(createDefaultProjectState())).oversizedCuts).toEqual([]);
    }
  });

  it("rejects absurd quantities rather than looping", () => {
    expect(() => optimizeCutList(createDefaultProjectState(), [line({ quantity: 100_001 })])).toThrow("outside the supported range");
    expect(() => optimizeCutList(createDefaultProjectState(), [line({ quantity: -1 })])).toThrow(RangeError);
    expect(() => optimizeCutList(createDefaultProjectState(), [line({ quantity: 1.5 })])).toThrow(RangeError);
  });

  it("a ladder (no cut demands) yields an empty plan", () => {
    const ladder = applyParametersPatch(createDefaultProjectState(), { projectType: "ladder" });
    const result = optimizeCutList(ladder, buildMaterialManifest(ladder));
    expect(result).toMatchObject({ groups: [], totalStock: 0, totalWastePercent: 0, oversizedCuts: [] });
  });

  it("exports one CSV row per cut with unit-named numeric columns", () => {
    const project = createDefaultProjectState();
    const result = optimizeCutList(project, buildMaterialManifest(project));
    const rows = cutOptimizationCsv(result, project).split("\r\n");
    expect(rows[0]).toBe('"Stock profile","Material","Stock bar","Stock length (in)","Custom stock","Part","Cut length (in)","Offcut (in)","Kerf (in)"');
    expect(rows).toHaveLength(1 + result.groups.flatMap((g) => g.patterns).reduce((n, p) => n + p.cuts.length, 0));
    expect(cutOptimizationCsv(result, project)).toContain("Tread blanks");
    expect(rows[1]).toMatch(/,"0\.125"$/);
    const metric = createDefaultProjectState("metric");
    expect(cutOptimizationCsv(optimizeCutList(metric, buildMaterialManifest(metric)), metric).split("\r\n")[0]).toContain("Kerf (mm)");
  });
});

describe("illustrative cost estimate", () => {
  it("sums unit price ranges times quantity and rounds", () => {
    const lines = [line({ id: "treads", quantity: 10 }), line({ id: "tread-fasteners", quantity: 41 }), line({ id: "stringer-2", quantity: 2 })];
    const e = estimateIllustrativeMaterialCost(lines);
    expect(e.low).toBe(Math.round(10 * 12 + 41 * 0.15 + 2 * 25));
    expect(e.high).toBe(Math.round(10 * 35 + 41 * 0.6 + 2 * 70));
    expect(e.currency).toBe("USD");
  });

  it("is a positive range for the default design and a wider one for a spiral", () => {
    const base = estimateIllustrativeMaterialCost(buildMaterialManifest(createDefaultProjectState()));
    expect(base.low).toBeGreaterThan(0);
    expect(base.high).toBeGreaterThan(base.low);
    const spiral = estimateIllustrativeMaterialCost(buildMaterialManifest(design({ style: "spiral" })));
    expect(spiral.high - spiral.low).toBeGreaterThan(base.high - base.low - 1);
  });

  it("prices unknown lines at zero and an empty list at zero", () => {
    expect(unitPriceRange({ id: "mystery" })).toEqual([0, 0]);
    expect(estimateIllustrativeMaterialCost([line({ id: "mystery", quantity: 5 })])).toMatchObject({ low: 0, high: 0 });
    expect(estimateIllustrativeMaterialCost([])).toMatchObject({ low: 0, high: 0 });
  });

  it("states the three fixed assumptions verbatim", () => {
    expect(estimateIllustrativeMaterialCost([]).assumptions).toEqual([
      "Broad illustrative U.S. planning ranges only; replace with local supplier quotes.",
      "Excludes tax, delivery, labor, finish, waste, concrete, engineered hardware, permits, and site-specific design.",
      "Quantities are preliminary and may not capture every required component or cut allowance.",
    ]);
    expect(COST_ASSUMPTIONS).toHaveLength(3);
  });

  it("a ladder manifest is priced from its two lines", () => {
    const ladder = applyParametersPatch(createDefaultProjectState(), { projectType: "ladder" });
    expect(estimateIllustrativeMaterialCost(buildMaterialManifest(ladder))).toMatchObject({ low: 123, high: 920 });
  });
});
