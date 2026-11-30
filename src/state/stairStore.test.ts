import { beforeEach, describe, expect, it } from "vitest";
import { resetFakes } from "../infra/ipc/fake";
import { openProject } from "../services/projectService";
import { createDefaultProjectState } from "../domain/stairs/normalize";
import { parseStairDoc } from "../domain/stairs/stairDoc";
import { useProjectStore } from "./projectStore";
import { useStairStore } from "./stairStore";

const store = () => useStairStore.getState();
const design = () => store().design;

beforeEach(async () => {
  resetFakes();
  await useProjectStore.getState().close();
  useStairStore.setState({ projectId: null });
  store().reset();
});

describe("unified project state", () => {
  it("recalculates metrics when design parameters change", () => {
    const before = design().calculatedMetrics.stringerLength;
    const result = store().updateDesignParameters({ stairParams: { totalRise: 120 } });
    expect(result.ok).toBe(true);
    expect(design().calculatedMetrics.stringerLength).toBeGreaterThan(before);
  });

  it("converts every dimensional field when changing project units", () => {
    expect(store().updateDesignParameters({ stairParams: { totalRise: 108.0625 } }).ok).toBe(true);
    store().setUnits("metric");
    expect(design().units).toBe("metric");
    expect(design().stairParams.totalRise).toBe(2745);
    expect(design().stairParams.balusterSpacingMax).toBe(100);
    store().setUnits("imperial");
    expect(design().stairParams.totalRise).toBe(108.0625);
  });

  it("switches metric display units without changing stored dimensions", () => {
    store().setDisplayUnit("cm");
    expect(design()).toMatchObject({ units: "metric", displayUnit: "cm" });
    expect(design().stairParams.totalRise).toBe(2743);
    store().setDisplayUnit("m");
    expect(design()).toMatchObject({ units: "metric", displayUnit: "m" });
    expect(design().stairParams.totalRise).toBe(2743);
    store().setDisplayUnit("in");
    expect(design()).toMatchObject({ units: "imperial", displayUnit: "in" });
    expect(design().stairParams.totalRise).toBe(108);
  });

  it("normalizes legacy saved projects without a display unit", () => {
    const { displayUnit: _displayUnit, ...legacy } = createDefaultProjectState("metric");
    void _displayUnit;
    expect(store().load(null, legacy).ok).toBe(true);
    expect(design().displayUnit).toBe("mm");
  });

  it("rejects invalid user or model updates without changing state", () => {
    const before = design().stairParams.totalRise;
    const result = store().updateDesignParameters({ stairParams: { totalRise: Number.NaN } });
    expect(!result.ok && result.error.code).toBe("VALIDATION");
    expect(design().stairParams.totalRise).toBe(before);
  });

  it("normalizes L/U landing size and protects spiral walking-line dimensions", () => {
    expect(store().updateDesignParameters({ projectType: "staircase", stairParams: { style: "l-shaped", width: 42 } }).ok).toBe(true);
    expect(design().stairParams.landingLength).toBe(42);
    const landing = store().updateDesignParameters({ stairParams: { landingLength: 30 } });
    expect(!landing.ok && landing.error.message).toBe("Landing length must be at least the stair width.");
    const radius = store().updateDesignParameters({ stairParams: { style: "spiral", spiralRadius: 20 } });
    expect(!radius.ok && radius.error.message).toBe("Spiral radius must exceed half the stair width.");
  });

  it("provides a JSON-serializable single source of truth", () => {
    const roundTrip = JSON.parse(JSON.stringify(createDefaultProjectState()));
    expect(roundTrip.projectType).toBe("staircase");
    expect(roundTrip.calculatedMetrics.stepCount).toBe(14);
    expect(roundTrip.stairParams.totalRise).toBe(108);
  });

  it("loads a saved parameter snapshot and recalculates instead of trusting stored metrics", () => {
    const saved = createDefaultProjectState();
    const altered = { ...saved, stairParams: { ...saved.stairParams, totalRise: 120 }, calculatedMetrics: { ...saved.calculatedMetrics, stepCount: 999 } };
    expect(store().load(null, altered).ok).toBe(true);
    expect(design().stairParams.totalRise).toBe(120);
    expect(design().calculatedMetrics.stepCount).not.toBe(999);
  });

  it("rejects invalid saved projects without replacing the current state", () => {
    const before = design().stairParams.totalRise;
    const base = createDefaultProjectState();
    const result = store().load(null, { ...base, stairParams: { ...base.stairParams, totalRise: Number.NaN } });
    expect(result.ok).toBe(false);
    expect(design().stairParams.totalRise).toBe(before);
  });
});

describe("normalizer rules", () => {
  const patchStair = (stairParams: Record<string, unknown>) => store().updateDesignParameters({ stairParams: stairParams as never });
  const message = (r: ReturnType<typeof patchStair>) => (r.ok ? null : r.error.message);

  it("requires positive finite lengths, except headroom which may be 0 or null", () => {
    expect(message(patchStair({ width: 0 }))).toBe("width must be greater than zero.");
    expect(message(patchStair({ totalRun: -5 }))).toBe("totalRun must be greater than zero.");
    expect(message(patchStair({ nosing: Infinity }))).toBe("nosing must be a finite number.");
    expect(message(patchStair({ treadThickness: "1" }))).toBe("treadThickness must be a finite number.");
    expect(patchStair({ headroomClearance: 0 }).ok).toBe(true);
    expect(message(patchStair({ headroomClearance: -1 }))).toBe("headroomClearance must be greater than zero.");
    expect(patchStair({ headroomClearance: null, railingRunOverride: null }).ok).toBe(true);
    expect(message(patchStair({ totalRise: null }))).toBe("totalRise must be a finite number.");
  });

  it("caps lengths at 100,000 in / 2,540,000 mm", () => {
    expect(message(patchStair({ totalRun: 100_001 }))).toBe("totalRun is outside the supported range.");
    expect(patchStair({ totalRun: 100_000 }).ok).toBe(true);
    store().setUnits("metric");
    expect(message(patchStair({ totalRun: 2_540_001 }))).toBe("totalRun is outside the supported range.");
  });

  it("rounds lengths to 1/16 in (imperial) and 1 mm (metric)", () => {
    patchStair({ width: 36.03 });
    expect(design().stairParams.width).toBe(36); // 576.5 sixteenths rounds down
    patchStair({ width: 36.04 });
    expect(design().stairParams.width).toBe(36.0625);
    store().setUnits("metric");
    patchStair({ width: 914.4 });
    expect(design().stairParams.width).toBe(914);
  });

  it("validates style and spiral turns (and rounds turns to 3 decimals)", () => {
    expect(message(patchStair({ style: "helix" }))).toBe("Unknown staircase style.");
    expect(message(patchStair({ spiralTurns: 0 }))).toBe("Spiral turns must be greater than zero and no more than four.");
    expect(message(patchStair({ spiralTurns: 4.5 }))).toBe("Spiral turns must be greater than zero and no more than four.");
    patchStair({ spiralTurns: 1.23456 });
    expect(design().stairParams.spiralTurns).toBe(1.235);
    expect(patchStair({ spiralTurns: 4 }).ok).toBe(true);
  });

  it("validates ladders", () => {
    const ladder = (p: Record<string, unknown>) => store().updateDesignParameters({ ladderParams: p as never });
    expect(!ladder({ workingHeight: 0 }).ok).toBe(true);
    expect(message(ladder({ ladderType: "rope" }) as never)).toBe("Unknown ladder type.");
    expect(message(ladder({ surfaceType: "lava" }) as never)).toBe("Unknown ladder surface.");
    expect(ladder({ workingHeight: 100.03, ladderType: "step", surfaceType: "wood" }).ok).toBe(true);
    expect(design().ladderParams).toMatchObject({ ladderType: "step", surfaceType: "wood" });
  });

  it("a failed patch applies nothing, even when part of it was valid", () => {
    const before = design();
    const r = store().updateDesignParameters({ projectType: "ladder", stairParams: { width: -1 } });
    expect(r.ok).toBe(false);
    expect(design()).toBe(before);
  });

  it("raises a too-short landing to the stair width when the patch did not set it", () => {
    patchStair({ style: "u-shaped" });
    patchStair({ width: 48 });
    expect(design().stairParams.landingLength).toBe(48);
  });
});

describe("code compliance", () => {
  it("is true for the default design and follows the audit's verdict (no failures, no warnings)", () => {
    expect(design().calculatedMetrics.codeCompliant).toBe(true);
    expect(store().auditBuildingCode().allPassing).toBe(true);

    // A warning (headroom not measured) is enough to clear the flag.
    store().updateDesignParameters({ stairParams: { headroomClearance: null } });
    expect(store().auditBuildingCode().warningCount).toBe(1);
    expect(design().calculatedMetrics.codeCompliant).toBe(false);

    store().updateDesignParameters({ stairParams: { headroomClearance: 80 } });
    expect(design().calculatedMetrics.codeCompliant).toBe(true);

    // A failure (tread under 10 in) clears it too.
    store().updateDesignParameters({ stairParams: { totalRun: 100 } });
    expect(store().auditBuildingCode().failCount).toBe(1);
    expect(design().calculatedMetrics.codeCompliant).toBe(false);
  });

  it("is recomputed on load, never trusted from the stored document", () => {
    const saved = { ...createDefaultProjectState(), calculatedMetrics: { ...createDefaultProjectState().calculatedMetrics, codeCompliant: false } };
    store().load(null, { ...saved, stairParams: { ...saved.stairParams, totalRun: 132 } });
    expect(design().calculatedMetrics.codeCompliant).toBe(true);
  });

  it("flips with the project type: ladders are audited separately", () => {
    store().updateDesignParameters({ projectType: "ladder" });
    expect(store().auditBuildingCode().findings.map((f) => f.id)).toEqual(["ladder-setback", "ladder-roof-extension", "ladder-overlap"]);
  });
});

describe("documents", () => {
  it("parseStairDoc drops metrics, fills defaults, and reports an unsupported format", () => {
    const doc = parseStairDoc({ ...createDefaultProjectState(), calculatedMetrics: { stepCount: 1 } });
    expect("calculatedMetrics" in doc).toBe(false);
    expect(doc.stairParams.totalRise).toBe(108);
    expect(() => parseStairDoc({ nonsense: true })).toThrow("Saved project has an unsupported format.");
    expect(() => parseStairDoc(null)).toThrow("Saved project has an unsupported format.");
    const partial = parseStairDoc({ projectType: "ladder", units: "metric", stairParams: {}, ladderParams: { workingHeight: 3000 } });
    expect(partial).toMatchObject({ projectType: "ladder", displayUnit: "mm" });
    expect(partial.ladderParams.workingHeight).toBe(3000);
    expect(partial.stairParams.totalRise).toBe(2743);
  });

  it("autosaves only the document (no derived metrics) for the open project", async () => {
    expect(await useProjectStore.getState().create("stair", "Porch")).toBe(true);
    const current = useProjectStore.getState().current;
    if (current?.kind !== "stair") throw new Error("expected a stair project");
    expect(store().load(current.summary.id, current.doc).ok).toBe(true);
    store().updateDesignParameters({ stairParams: { totalRise: 120 } });
    await useProjectStore.getState().close(); // flushes the debounced save

    const reopened = await openProject(current.summary.id);
    if (!reopened.ok || reopened.value.kind !== "stair") throw new Error("reopen failed");
    expect(reopened.value.doc.stairParams.totalRise).toBe(120);
    expect("calculatedMetrics" in reopened.value.doc).toBe(false);
  });

  it("reset restores defaults and bumps the revision", () => {
    store().updateDesignParameters({ stairParams: { totalRise: 120 } });
    const rev = store().revision;
    store().reset();
    expect(design().stairParams.totalRise).toBe(108);
    expect(store().revision).toBe(rev + 1);
  });
});
