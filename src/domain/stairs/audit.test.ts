import { describe, expect, it } from "vitest";
import { BUILDING_CODE_DISCLAIMER, maxRiserHeight, runBuildingCodeAudit } from "./audit";
import { applyParametersPatch, createDefaultProjectState } from "./normalize";
import { calculateLadderGeometry } from "./ladderGeometry";
import type { EngineeringUnits, LengthUnit, LadderParameters, ProjectParametersPatch, StairParameters } from "./types";

const stair = (stairParams: Partial<StairParameters>, units: EngineeringUnits = "imperial", displayUnit?: LengthUnit) => {
  const base = createDefaultProjectState(units, displayUnit);
  return applyParametersPatch(base, { stairParams });
};
const ladder = (ladderParams: Partial<LadderParameters>, units: EngineeringUnits = "imperial") =>
  applyParametersPatch(createDefaultProjectState(units), { projectType: "ladder", ladderParams } as ProjectParametersPatch);

const status = (project: Parameters<typeof runBuildingCodeAudit>[0], id: string) => runBuildingCodeAudit(project).findings.find((f) => f.id === id)?.status;

describe("legacy audit expectations", () => {
  it("uses site-measured headroom and cites deterministic audit rules", () => {
    const project = createDefaultProjectState();
    expect(runBuildingCodeAudit(project).allPassing).toBe(true);

    const noMeasurement = { ...project, stairParams: { ...project.stairParams, headroomClearance: null } };
    const report = runBuildingCodeAudit(noMeasurement);
    const headroom = report.findings.find((item) => item.id === "stair-headroom");
    expect(headroom?.status).toBe("warning");
    expect(headroom?.citation).toContain("IRC R311.7.2");
    expect(report.disclaimer).toContain("local building official");
  });

  it("treats a step ladder as self-supporting (no leaning-ladder setback)", () => {
    const result = calculateLadderGeometry(144, "imperial", "step");
    expect(result.baseSetback).toBe(0);
    const project = { ...createDefaultProjectState(), projectType: "ladder" as const, ladderParams: { ...createDefaultProjectState().ladderParams, ladderType: "step" as const } };
    expect(runBuildingCodeAudit(project).findings[0].title).toBe("Self-supporting ladder setup");
  });
});

describe("staircase findings and their boundaries", () => {
  it("lists findings in order and passes the default design in both unit systems", () => {
    for (const units of ["imperial", "metric"] as const) {
      const report = runBuildingCodeAudit(createDefaultProjectState(units));
      expect(report.findings.map((f) => f.id)).toEqual(["stair-riser", "stair-tread", "baluster-opening", "stair-headroom"]);
      expect(report).toMatchObject({ passCount: 4, warningCount: 0, failCount: 0, allPassing: true, disclaimer: BUILDING_CODE_DISCLAIMER });
    }
  });

  // [label, units, patch, expected status]. Comparisons use exact (unrounded) values.
  const riserCases: Array<[string, EngineeringUnits, Partial<StairParameters>, "pass" | "fail"]> = [
    ["4 in rise: exactly the minimum", "imperial", { totalRise: 4 }, "pass"],
    ["3 15/16 in rise: below the minimum", "imperial", { totalRise: 3.9375 }, "fail"],
    ["7 3/4 in rise: exactly the maximum", "imperial", { totalRise: 7.75 }, "pass"],
    ["7 13/16 in needs 2 risers of 3 29/32 in: below the minimum", "imperial", { totalRise: 7.8125 }, "fail"],
    ["102 mm rise (4 in, rounded)", "metric", { totalRise: 102 }, "pass"],
    ["101 mm rise", "metric", { totalRise: 101 }, "fail"],
    ["196 mm rise: within the maximum", "metric", { totalRise: 196 }, "pass"],
    ["197 mm rise is over 7 3/4 in, so 2 risers of 98.5 mm", "metric", { totalRise: 197 }, "fail"],
  ];
  it.each(riserCases)("riser: %s", (_label, units, patch, expected) => {
    expect(status(stair(patch, units), "stair-riser")).toBe(expected);
  });

  const treadCases: Array<[string, EngineeringUnits, Partial<StairParameters>, "pass" | "fail"]> = [
    ["13 treads at exactly 10 in", "imperial", { totalRun: 130 }, "pass"],
    ["13 treads just under 10 in", "imperial", { totalRun: 129.9375 }, "fail"],
    ["13 treads at exactly 254 mm", "metric", { totalRun: 3302 }, "pass"],
    ["13 treads at 253.9 mm", "metric", { totalRun: 3301 }, "fail"],
  ];
  it.each(treadCases)("tread: %s", (_label, units, patch, expected) => {
    expect(status(stair(patch, units), "stair-tread")).toBe(expected);
  });

  const headroomCases: Array<[string, EngineeringUnits, number | null, "pass" | "fail" | "warning"]> = [
    ["80 in measured", "imperial", 80, "pass"],
    ["79 15/16 in measured", "imperial", 79.9375, "fail"],
    ["0 in measured is a failure, not 'unmeasured'", "imperial", 0, "fail"],
    ["not measured", "imperial", null, "warning"],
    ["2032 mm (80 in)", "metric", 2032, "pass"],
    ["2031 mm", "metric", 2031, "fail"],
    ["not measured (metric)", "metric", null, "warning"],
  ];
  it.each(headroomCases)("headroom: %s", (_label, units, value, expected) => {
    expect(status(stair({ headroomClearance: value }, units), "stair-headroom")).toBe(expected);
  });

  it("ceiling height alone never establishes headroom", () => {
    const high = stair({ headroomCeilingHeight: 200, headroomClearance: null });
    const f = runBuildingCodeAudit(high).findings.find((x) => x.id === "stair-headroom");
    expect(f).toMatchObject({ status: "warning", title: "Headroom not measured" });
  });

  it("guard openings always meet the cap because the baluster count is solved against it", () => {
    for (const units of ["imperial", "metric"] as const) {
      const requested = units === "imperial" ? 6 : 150; // looser than the code cap
      const f = runBuildingCodeAudit(stair({ balusterSpacingMax: requested }, units)).findings.find((x) => x.id === "baluster-opening");
      expect(f?.status).toBe("pass");
      expect(f?.detail).toContain(units === "imperial" ? "(maximum 4 in)" : "(maximum 100 mm)");
    }
  });

  it("adds the spiral advisory as a warning (so a spiral is never 'all passing')", () => {
    const report = runBuildingCodeAudit(stair({ style: "spiral" }));
    expect(report.findings.at(-1)).toMatchObject({ id: "stair-layout-scope", status: "warning", title: "Spiral stair layout advisory" });
    expect(report.allPassing).toBe(false);
    expect(runBuildingCodeAudit(stair({ style: "l-shaped" })).findings.some((f) => f.id === "stair-layout-scope")).toBe(false);
  });

  it("formats details in the project's display unit", () => {
    const find = (p: ReturnType<typeof stair>) => runBuildingCodeAudit(p).findings[0].detail;
    expect(find(createDefaultProjectState("imperial"))).toBe("14 equal risers at 7 11/16 in; allowed range is 4 in–7 3/4 in.");
    expect(find(createDefaultProjectState("metric"))).toBe("14 equal risers at 196 mm; allowed range is 102 mm–197 mm.");
    expect(find(createDefaultProjectState("metric", "cm"))).toBe("14 equal risers at 19.6 cm; allowed range is 10.2 cm–19.7 cm.");
    expect(find(createDefaultProjectState("metric", "m"))).toBe("14 equal risers at 0.196 m; allowed range is 0.102 m–0.197 m.");
  });

  it("exposes the 7 3/4 in maximum riser in project units", () => {
    expect(maxRiserHeight("imperial")).toBe(7.75);
    expect(maxRiserHeight("metric")).toBe(197);
  });
});

describe("ladder findings and their boundaries", () => {
  it("extension ladder: setback, roof extension, overlap (in that order) all pass for a 12 ft job", () => {
    for (const units of ["imperial", "metric"] as const) {
      const report = runBuildingCodeAudit(ladder({}, units));
      expect(report.findings.map((f) => [f.id, f.status])).toEqual([
        ["ladder-setback", "pass"],
        ["ladder-roof-extension", "pass"],
        ["ladder-overlap", "pass"],
      ]);
      expect(report.allPassing).toBe(true);
    }
  });

  it("warns when rounding pushes the setup angle more than 2° from 75.5°", () => {
    // 1/16 in working height: the 1/16 in setback resolution gives 45°.
    const f = runBuildingCodeAudit(ladder({ workingHeight: 0.0625 })).findings[0];
    expect(f).toMatchObject({ id: "ladder-setback", status: "warning" });
    expect(f.detail).toContain("45°");
  });

  it("the 36 in roof extension meets the rule in both systems (914 mm is 36 in rounded)", () => {
    expect(status(ladder({}, "imperial"), "ladder-roof-extension")).toBe("pass");
    expect(status(ladder({}, "metric"), "ladder-roof-extension")).toBe("pass");
  });

  it("overlap: guidance within the table, warning beyond it", () => {
    expect(status(ladder({ workingHeight: 144 }), "ladder-overlap")).toBe("pass");
    const tall = runBuildingCodeAudit(ladder({ workingHeight: 700 })).findings.find((f) => f.id === "ladder-overlap");
    expect(tall?.status).toBe("warning");
    expect(tall?.detail).toContain("exceeds the overlap table range");
  });

  it("single ladders skip the overlap finding; step ladders are self-supporting", () => {
    expect(runBuildingCodeAudit(ladder({ ladderType: "single" })).findings.map((f) => f.id)).toEqual(["ladder-setback", "ladder-roof-extension"]);
    const step = runBuildingCodeAudit(ladder({ ladderType: "step" }));
    expect(step.findings.map((f) => f.id)).toEqual(["ladder-setback", "ladder-roof-extension"]);
    expect(step.findings[0]).toMatchObject({ title: "Self-supporting ladder setup", status: "pass" });
    expect(step.findings[1].detail).toContain("not an extension ladder");
    expect(step.allPassing).toBe(true);
  });
});

describe("citations are a compliance contract", () => {
  it("pins every citation string", () => {
    const all = [
      ...runBuildingCodeAudit(stair({ style: "spiral", headroomClearance: null })).findings,
      ...runBuildingCodeAudit(stair({})).findings.filter((f) => f.id === "stair-headroom"),
      ...runBuildingCodeAudit(ladder({})).findings,
      ...runBuildingCodeAudit(ladder({ ladderType: "step" })).findings.filter((f) => f.id === "ladder-setback"),
    ];
    const byKey = new Map(all.map((f) => [`${f.id}|${f.status}|${f.title}`, f.citation]));
    expect(Object.fromEntries([...byKey].sort())).toEqual({
      "baluster-opening|pass|Guard opening spacing":
        "IRC R312.1.3 (2021): guard openings generally must not allow passage of a 4 in sphere; the stair-side triangular opening exception differs. Verify adopted edition.",
      "ladder-overlap|pass|Extension ladder overlap": "ANSI A14.2 overlap guidance (edition-specific); follow the ladder manufacturer's instructions.",
      "ladder-roof-extension|pass|Access landing extension":
        "OSHA 29 CFR 1926.1053(b)(6): side rails extend at least 3 ft above an upper landing, unless an equivalent secure handhold is provided.",
      "ladder-setback|pass|Ladder setup angle":
        "OSHA 29 CFR 1926.1053(b)(5)(i): non-self-supporting ladders are positioned so the horizontal distance is about one-quarter of the working length.",
      "ladder-setback|pass|Self-supporting ladder setup": "OSHA 29 CFR 1926.1053: use portable ladders in accordance with their design and manufacturer's instructions.",
      "stair-headroom|pass|Stair headroom": "IRC R311.7.2 (2021): 6 ft 8 in minimum headroom; verify measurement method and adopted edition.",
      "stair-headroom|warning|Headroom not measured": "IRC R311.7.2 (2021): 6 ft 8 in minimum headroom; verify measurement method and adopted edition.",
      "stair-layout-scope|warning|Spiral stair layout advisory": "IRC R311.7.10 (2021): spiral stairway requirements; verify adopted edition and all dimensional provisions.",
      "stair-riser|pass|Stair riser height": "IRC R311.7.5.1 (2021): riser height is 4 in minimum and 7¾ in maximum; verify adopted edition.",
      "stair-tread|pass|Stair tread depth": "IRC R311.7.5.2 (2021): minimum tread depth 10 in, measured nosing-to-nosing; verify adopted edition.",
    });
  });

  it("the disclaimer is fixed and always attached", () => {
    expect(BUILDING_CODE_DISCLAIMER).toBe(
      "Code checks are informational only. Confirm the currently adopted code, local amendments, manufacturer instructions, and site conditions with your local building official or a qualified professional.",
    );
    expect(runBuildingCodeAudit(ladder({})).disclaimer).toBe(BUILDING_CODE_DISCLAIMER);
    expect(runBuildingCodeAudit(stair({ style: "spiral" })).disclaimer).toBe(BUILDING_CODE_DISCLAIMER);
  });
});
