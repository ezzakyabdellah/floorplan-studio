import { describe, expect, it } from "vitest";
import { buildLadder3DLayout, buildStair3DLayout, calculateHeadroomProfile } from "./layout3d";
import { calculateLadderGeometry } from "./ladderGeometry";
import { calculateStairGeometry } from "./stairGeometry";
import { applyParametersPatch, createDefaultProjectState } from "./normalize";
import { projectUnitsToFeet } from "./units";
import type { EngineeringUnits, StairStyle } from "./types";

const STYLES: StairStyle[] = ["straight", "l-shaped", "u-shaped", "spiral"];
const UNITS: EngineeringUnits[] = ["imperial", "metric"];
const RISES_IN = [40, 80, 108, 200, 300];

function design(style: StairStyle, units: EngineeringUnits, riseInches: number) {
  const base = createDefaultProjectState(units);
  const totalRise = units === "imperial" ? riseInches : Math.round(riseInches * 25.4);
  return applyParametersPatch(base, { stairParams: { style, totalRise } });
}

describe("3D layout uses the calculator's geometry (no independent math)", () => {
  for (const style of STYLES) {
    for (const units of UNITS) {
      it(`${style} / ${units}: riser, tread and rise totals match for several heights`, () => {
        for (const rise of RISES_IN) {
          const project = design(style, units, rise);
          const geometry = calculateStairGeometry(project.stairParams, units);
          const layout = buildStair3DLayout(project);

          expect(layout.style).toBe(style);
          expect(layout.totalRise).toBeCloseTo(projectUnitsToFeet(project.stairParams.totalRise, units), 6);

          if (style === "spiral") {
            expect(layout.flights).toHaveLength(0);
            expect(layout.spiralTreads).toHaveLength(geometry.treadCount);
          } else {
            expect(layout.flights.reduce((n, f) => n + f.riserCount, 0)).toBe(geometry.stepCount);
            expect(layout.flights.reduce((n, f) => n + f.treadCount, 0)).toBe(geometry.treadCount);
            expect(layout.flights.reduce((n, f) => n + f.rise, 0)).toBeCloseTo(layout.totalRise, 6);
            expect(layout.flights.reduce((n, f) => n + f.run, 0)).toBeCloseTo(projectUnitsToFeet(project.stairParams.totalRun, units), 6);
            expect(layout.landings).toHaveLength(style === "straight" ? 0 : 1);
          }
          // The same numbers are in the metrics the UI shows.
          expect(project.calculatedMetrics.stepCount).toBe(geometry.stepCount);
          expect(project.calculatedMetrics.treadCount).toBe(geometry.treadCount);
        }
      });
    }
  }

  it("L/U flights split risers ceil(steps/2) first and treads ceil(treads/2) first", () => {
    for (const style of ["l-shaped", "u-shaped"] as const) {
      const project = design(style, "imperial", 108); // 14 risers, 13 treads
      const [first, second] = buildStair3DLayout(project).flights;
      expect([first.riserCount, second.riserCount]).toEqual([7, 7]);
      expect([first.treadCount, second.treadCount]).toEqual([7, 6]);
    }
  });

  it("the landing is landingLength × width (in feet)", () => {
    const project = applyParametersPatch(createDefaultProjectState(), { stairParams: { style: "l-shaped", landingLength: 48, width: 42 } });
    const [landing] = buildStair3DLayout(project).landings;
    expect(landing.length).toBeCloseTo(4, 6);
    expect(landing.width).toBeCloseTo(3.5, 6);
  });

  it("spiral treads cover the configured turns and the walk path is continuous and rising", () => {
    const project = applyParametersPatch(createDefaultProjectState(), { stairParams: { style: "spiral", spiralTurns: 2, spiralRadius: 48 } });
    const layout = buildStair3DLayout(project);
    const first = layout.spiralTreads[0];
    const last = layout.spiralTreads.at(-1)!;
    expect(last.endAngle - first.startAngle).toBeCloseTo(2 * 2 * Math.PI, 3);
    for (let i = 1; i < layout.walkPath.length; i += 1) expect(layout.walkPath[i].y).toBeGreaterThanOrEqual(layout.walkPath[i - 1].y - 1e-9);
    expect(layout.walkPath.at(-1)!.y).toBeCloseTo(layout.totalRise, 3);
  });

  it("ladder layout matches the ladder calculator in feet", () => {
    for (const units of UNITS) {
      for (const ladderType of ["extension", "single", "step"] as const) {
        const project = applyParametersPatch(createDefaultProjectState(units), { projectType: "ladder", ladderParams: { ladderType } });
        const calc = calculateLadderGeometry(project.ladderParams.workingHeight, units, ladderType);
        const layout = buildLadder3DLayout(project);
        expect(layout.workingHeight).toBeCloseTo(projectUnitsToFeet(project.ladderParams.workingHeight, units), 6);
        expect(layout.baseSetback).toBeCloseTo(projectUnitsToFeet(calc.baseSetback, units), 6);
        expect(layout.requiredLength).toBeCloseTo(projectUnitsToFeet(calc.requiredLength, units), 6);
        expect(layout.roofExtension).toBeCloseTo(projectUnitsToFeet(calc.roofExtension, units), 6);
        expect(layout.rails.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("headroom profile", () => {
  it("is 'unmeasured' (never a derived pass) when no clearance was measured", () => {
    const project = applyParametersPatch(createDefaultProjectState(), { stairParams: { headroomClearance: null, headroomCeilingHeight: 200 } });
    const profile = calculateHeadroomProfile(project);
    expect(profile).toMatchObject({ known: false, ceilingY: null, minimumClearance: null, belowCode: false });
    expect(profile.samples.every((s) => s.clearance === null && !s.belowCode)).toBe(true);
  });

  it("uses the measured clearance, with 80 in as the code line", () => {
    const ok = calculateHeadroomProfile(applyParametersPatch(createDefaultProjectState(), { stairParams: { headroomClearance: 80 } }));
    expect(ok).toMatchObject({ known: true, belowCode: false });
    const low = calculateHeadroomProfile(applyParametersPatch(createDefaultProjectState(), { stairParams: { headroomClearance: 79.9375 } }));
    expect(low.belowCode).toBe(true);
    expect(low.samples.some((s) => s.belowCode)).toBe(true);
    const metric = calculateHeadroomProfile(applyParametersPatch(createDefaultProjectState("metric"), { stairParams: { headroomClearance: 2031 } }));
    expect(metric.belowCode).toBe(true);
  });

  it("clearance grows toward the foot of the stair (the measured minimum is at the upper landing)", () => {
    const project = applyParametersPatch(createDefaultProjectState(), { stairParams: { headroomClearance: 80 } });
    const { samples } = calculateHeadroomProfile(project, buildStair3DLayout(project), 10);
    expect(samples).toHaveLength(11);
    expect(samples[0].clearance!).toBeGreaterThan(samples.at(-1)!.clearance!);
    expect(samples.at(-1)!.clearance!).toBeCloseTo(80 / 12, 6);
  });
});
