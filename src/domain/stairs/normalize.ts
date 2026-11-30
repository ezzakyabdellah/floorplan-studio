import { calculateProjectMetrics } from "./metrics";
import { defaultLadderParameters } from "./ladderGeometry";
import { defaultStairParameters } from "./stairGeometry";
import { convertLength, resolveLengthUnit, roundLength } from "./units";
import type {
  CalculatedMetrics,
  EngineeringUnits,
  LadderParameters,
  LengthUnit,
  ProjectParametersPatch,
  ProjectState,
  StairParameters,
} from "./types";

/** The persisted document: every design input, never the derived metrics. */
export type StairDoc = Omit<ProjectState, "calculatedMetrics">;

/**
 * Hook for the building-code audit (a separate plan). Until one is registered, `codeCompliant` is false.
 * The audit sees the project with provisional metrics, exactly as the legacy store did.
 */
export type CodeAudit = (project: ProjectState) => { failCount: number; warningCount: number };

let codeAudit: CodeAudit | null = null;

export function registerCodeAudit(audit: CodeAudit | null): void {
  codeAudit = audit;
}

const STAIR_LENGTH_FIELDS = [
  "totalRise",
  "totalRun",
  "width",
  "landingLength",
  "spiralRadius",
  "railingRunOverride",
  "treadThickness",
  "riserThickness",
  "nosing",
  "headroomCeilingHeight",
  "headroomClearance",
  "balusterSpacingMax",
  "balusterThickness",
] as const;

function convertStairParameters(params: StairParameters, from: EngineeringUnits, to: EngineeringUnits): StairParameters {
  const converted = { ...params };
  for (const field of STAIR_LENGTH_FIELDS) {
    const value = params[field];
    if (typeof value === "number") converted[field] = convertLength(value, from, to);
  }
  // Keep the guard-opening default at the conservative 4 in / 100 mm in either unit system.
  converted.balusterSpacingMax = to === "imperial" ? 4 : 100;
  return converted;
}

function convertLadderParameters(params: LadderParameters, from: EngineeringUnits, to: EngineeringUnits): LadderParameters {
  return { ...params, workingHeight: convertLength(params.workingHeight, from, to) };
}

/** Validates and rounds stair parameters. Thrown RangeError messages are user-facing. */
export function normalizeStairPatch(current: StairParameters, patch: Partial<StairParameters>, units: EngineeringUnits): StairParameters {
  const next = { ...current, ...patch };
  for (const field of STAIR_LENGTH_FIELDS) {
    const value = next[field];
    if ((field === "headroomClearance" || field === "railingRunOverride") && value === null) continue;
    if (typeof value !== "number" || !Number.isFinite(value)) throw new RangeError(`${field} must be a finite number.`);
    if ((field !== "headroomClearance" && value <= 0) || (field === "headroomClearance" && value < 0)) {
      throw new RangeError(`${field} must be greater than zero.`);
    }
    if (value > (units === "imperial" ? 100_000 : 2_540_000)) throw new RangeError(`${field} is outside the supported range.`);
    next[field] = roundLength(value, units);
  }
  if (!["straight", "l-shaped", "u-shaped", "spiral"].includes(next.style)) throw new RangeError("Unknown staircase style.");
  if (!Number.isFinite(next.spiralTurns) || next.spiralTurns <= 0 || next.spiralTurns > 4) {
    throw new RangeError("Spiral turns must be greater than zero and no more than four.");
  }
  next.spiralTurns = Number(next.spiralTurns.toFixed(3));
  if ((next.style === "l-shaped" || next.style === "u-shaped") && next.landingLength < next.width) {
    if (patch.landingLength !== undefined) throw new RangeError("Landing length must be at least the stair width.");
    next.landingLength = next.width;
  }
  if (next.style === "spiral" && next.spiralRadius <= next.width / 2) {
    throw new RangeError("Spiral radius must exceed half the stair width.");
  }
  return next;
}

export function normalizeLadderPatch(current: LadderParameters, patch: Partial<LadderParameters>, units: EngineeringUnits): LadderParameters {
  const next = { ...current, ...patch };
  if (!Number.isFinite(next.workingHeight) || next.workingHeight <= 0) throw new RangeError("Working height must be greater than zero.");
  next.workingHeight = roundLength(next.workingHeight, units);
  if (!["extension", "single", "step"].includes(next.ladderType)) throw new RangeError("Unknown ladder type.");
  if (!["concrete", "wood", "soil", "other"].includes(next.surfaceType)) throw new RangeError("Unknown ladder surface.");
  return next;
}

/** Attaches freshly derived metrics. Stored metrics are never trusted. */
export function withMetrics(project: StairDoc): ProjectState {
  const provisional: ProjectState = { ...project, calculatedMetrics: {} as CalculatedMetrics };
  const report = codeAudit?.(provisional);
  const compliant = report ? report.failCount === 0 && report.warningCount === 0 : false;
  return { ...provisional, calculatedMetrics: calculateProjectMetrics(provisional, compliant) };
}

export function createDefaultProjectState(units: EngineeringUnits = "imperial", displayUnit?: LengthUnit): ProjectState {
  return withMetrics({
    projectType: "staircase",
    units,
    displayUnit: resolveLengthUnit(units, displayUnit),
    stairParams: defaultStairParameters(units),
    ladderParams: defaultLadderParameters(units),
  });
}

/** Strips derived values, leaving the persisted document. */
export function toStairDoc(project: StairDoc | ProjectState): StairDoc {
  return {
    projectType: project.projectType,
    units: project.units,
    displayUnit: project.displayUnit,
    stairParams: project.stairParams,
    ladderParams: project.ladderParams,
  };
}

/**
 * Applies a parameter patch. A displayUnit of `in` implies imperial and any other implies metric;
 * switching unit systems converts every length. Throws RangeError (user-facing message) on invalid input.
 */
export function applyParametersPatch(current: ProjectState, patch: ProjectParametersPatch): ProjectState {
  const requested = patch.displayUnit;
  const units: EngineeringUnits = patch.units ?? (requested === "in" ? "imperial" : requested ? "metric" : current.units);
  const displayUnit = resolveLengthUnit(units, requested ?? current.displayUnit);
  const baseStair = units === current.units ? current.stairParams : convertStairParameters(current.stairParams, current.units, units);
  const baseLadder = units === current.units ? current.ladderParams : convertLadderParameters(current.ladderParams, current.units, units);
  return withMetrics({
    projectType: patch.projectType ?? current.projectType,
    units,
    displayUnit,
    stairParams: normalizeStairPatch(baseStair, patch.stairParams ?? {}, units),
    ladderParams: normalizeLadderPatch(baseLadder, patch.ladderParams ?? {}, units),
  });
}

/**
 * Re-validates a stored document against defaults and recomputes metrics. Missing fields take defaults,
 * stored `calculatedMetrics` are ignored. Throws RangeError for unsupported or invalid documents.
 */
export function loadProjectState(project: unknown): ProjectState {
  const p = project as Partial<ProjectState> | null | undefined;
  if (
    !p ||
    typeof p !== "object" ||
    !["imperial", "metric"].includes(p.units as string) ||
    !["staircase", "ladder"].includes(p.projectType as string) ||
    typeof p.stairParams !== "object" ||
    p.stairParams === null ||
    typeof p.ladderParams !== "object" ||
    p.ladderParams === null
  ) {
    throw new RangeError("Saved project has an unsupported format.");
  }
  const units = p.units as EngineeringUnits;
  const defaults = createDefaultProjectState(units, p.displayUnit);
  return withMetrics({
    projectType: p.projectType as ProjectState["projectType"],
    units,
    displayUnit: defaults.displayUnit,
    stairParams: normalizeStairPatch(defaults.stairParams, p.stairParams, units),
    ladderParams: normalizeLadderPatch(defaults.ladderParams, p.ladderParams, units),
  });
}
