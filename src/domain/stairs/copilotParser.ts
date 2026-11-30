import { feetToProjectUnits, formatLength, inchesToProjectUnits, lengthUnitLabel } from "./units";
import { type EngineeringUnits, type LengthUnit, type ProjectParametersPatch, type ProjectState, type StairStyle } from "./types";

export const DIMENSION =
  /(\d+\s+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d+(?:\.\d+)?)\s*(?:-\s*)?(millimeters?|mm|centimeters?|cm|meters?|m|inches?|in|feet|foot|ft|')/gi;

export function parseNumber(value: string): number {
  const mixed = value.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  if (value.includes("/")) {
    const [numerator, denominator] = value.split("/").map(Number);
    return denominator ? numerator / denominator : Number.NaN;
  }
  return Number(value);
}

export function dimensionInProjectUnits(
  value: number,
  unit: string,
  projectUnits: EngineeringUnits,
) {
  const normalized = unit.toLowerCase();
  const inches =
    normalized.startsWith("ft") ||
    normalized === "feet" ||
    normalized === "foot" ||
    normalized === "'"
      ? value * 12
      : normalized.startsWith("mm")
        ? value / 25.4
        : normalized.startsWith("cm")
          ? value / 2.54
          : normalized === "m" || normalized.startsWith("meter")
            ? (value * 1000) / 25.4
          : value;
  return projectUnits === "imperial"
    ? inchesToProjectUnits(inches, "imperial")
    : feetToProjectUnits(inches / 12, "metric");
}

export function inferDimensionTarget(
  before: string,
  after: string,
): "totalRise" | "totalRun" | "width" | "workingHeight" | "headroomClearance" | "headroomCeilingHeight" | "balusterSpacingMax" | "landingLength" | "spiralRadius" | "railingRunOverride" | null {
  const labels = [
    ["workingHeight", /\bworking\s+height\b|\bladder\s+height\b/gi],
    ["headroomClearance", /\bheadroom\b|\bclearance\b/gi],
    ["balusterSpacingMax", /\bbaluster\b|\bguard\s+spacing\b|\bopening\s+spacing\b/gi],
    ["width", /\b(?:stair(?:case)?\s+)?width\b/gi],
    ["landingLength", /\blanding(?:\s+(?:length|size))?\b/gi],
    ["spiralRadius", /\bspiral\s+radius\b|\b(?:inner|outer)\s+radius\b/gi],
    ["railingRunOverride", /\brailing\s+run\b|\bhandrail\s+length\b|\brail\s+length\b/gi],
    ["totalRun", /\bhallway\b|\bhorizontal\b|\btotal\s+run\b|\brun\b|\blength\b/gi],
    ["headroomCeilingHeight", /\bceiling\s+height\b/gi],
    ["totalRise", /\bfloor[- ]to[- ]floor\b|\btotal\s+rise\b|\brise\b|\bvertical\s+height\b|\bheight\b/gi],
  ] as const;
  let closest:
    | {
        target: (typeof labels)[number][0];
        distance: number;
      }
    | undefined;

  for (const [target, expression] of labels) {
    expression.lastIndex = 0;
    for (const match of before.matchAll(expression)) {
      const distance = before.length - (match.index ?? 0) - match[0].length;
      if (!closest || distance < closest.distance) closest = { target, distance };
    }
    expression.lastIndex = 0;
    for (const match of after.matchAll(expression)) {
      const distance = match.index ?? 0;
      if (!closest || distance < closest.distance) closest = { target, distance };
    }
  }
  return closest?.target ?? null;
}

/**
 * Small, explicit offline command parser for common dimensions and design
 * attributes. It only extracts requested parameters; all resulting geometry
 * and audits still come from the deterministic calculation modules.
 */
export function parseOfflineDesignRequest(
  request: string,
  state: Pick<ProjectState, "units">,
): ProjectParametersPatch | null {
  const patch: ProjectParametersPatch = {};
  const text = request.toLowerCase();
  const styleMatch = text.match(/\b(u[- ]shaped|l[- ]shaped|spiral|straight)\b/);
  if (styleMatch) {
    const styleText = styleMatch[1].replace(" ", "-") as StairStyle;
    patch.stairParams = { style: styleText };
    patch.projectType = "staircase";
  }
  const spiralTurnsMatch = text.match(
    /\b(\d+(?:\.\d+)?)\s*(?:full\s+)?turns?\b/,
  );
  if (spiralTurnsMatch) {
    patch.projectType = "staircase";
    patch.stairParams = {
      ...patch.stairParams,
      style: "spiral",
      spiralTurns: Number(spiralTurnsMatch[1]),
    };
  }
  if (/\b(ladder|setback|extension ladder|step ladder)\b/.test(text)) {
    patch.projectType = "ladder";
    const ladderParams: NonNullable<ProjectParametersPatch["ladderParams"]> = {};
    if (/\bextension\b/.test(text)) ladderParams.ladderType = "extension";
    else if (/\bstep ladder\b/.test(text)) ladderParams.ladderType = "step";
    const surface = text.match(/\b(concrete|wood|soil|ground)\b/);
    if (surface) {
      ladderParams.surfaceType = surface[1] === "ground" ? "soil" : surface[1] as "concrete" | "wood" | "soil";
    }
    patch.ladderParams = { ...patch.ladderParams, ...ladderParams };
  }
  if (/\b(?:use|switch to|set units to|in)\s+metric\b|\bmetric units\b/.test(text)) {
    patch.units = "metric";
  } else if (
    /\b(?:use|switch to|set units to|in)\s+imperial\b|\bimperial units\b/.test(
      text,
    )
  ) {
    patch.units = "imperial";
  }

  const targetUnits = patch.units ?? state.units;
  const matches = [...request.matchAll(DIMENSION)];
  for (const match of matches) {
    const number = parseNumber(match[1]);
    if (!Number.isFinite(number)) continue;
    const index = match.index ?? 0;
    const separators = /[,;]|\s+\b(?:and|then)\b\s+/gi;
    const precedingText = request.slice(0, index);
    const precedingSeparators = [...precedingText.matchAll(separators)];
    const lastSeparator =
      precedingSeparators[precedingSeparators.length - 1];
    const segmentStart =
      lastSeparator
        ? (lastSeparator.index ?? 0) + lastSeparator[0].length
        : Math.max(0, index - 48);
    const afterIndex = index + match[0].length;
    const followingText = request.slice(afterIndex);
    separators.lastIndex = 0;
    const nextSeparator = separators.exec(followingText);
    const segmentEnd =
      nextSeparator?.index === undefined
        ? afterIndex + 48
        : afterIndex + nextSeparator.index;
    const before = request.slice(segmentStart, index);
    const after = request.slice(afterIndex, segmentEnd);
    const target = inferDimensionTarget(before, after);
    if (!target) continue;
    const value = dimensionInProjectUnits(number, match[2], targetUnits);
    if (target === "workingHeight") {
      patch.projectType = "ladder";
      patch.ladderParams = {
        ...patch.ladderParams,
        workingHeight: value,
      };
    } else {
      patch.projectType ??= "staircase";
      patch.stairParams = {
        ...patch.stairParams,
        [target]: value,
      };
    }
  }

  return Object.keys(patch).length ? patch : null;
}

export function constrainToExplicitRequest(
  modelPatch: ProjectParametersPatch,
  explicitPatch: ProjectParametersPatch | null,
  request: string,
): ProjectParametersPatch {
  if (explicitPatch) {
    const result: ProjectParametersPatch = { ...explicitPatch };
    if (
      !result.projectType &&
      /\b(?:stair(?:case)?|ladder)\b/i.test(request)
    ) {
      result.projectType = modelPatch.projectType;
    }
    if (!result.units && /\b(?:metric|imperial)\b/i.test(request)) {
      result.units = modelPatch.units;
    }
    const modelStyle = modelPatch.stairParams?.style;
    if (
      !result.stairParams?.style &&
      modelStyle
    ) {
      result.stairParams = {
        ...result.stairParams,
        style: modelStyle,
      };
    }
    return result;
  }

  // The model sometimes emits zero-filled defaults for fields the user never
  // mentioned. Zero is invalid for all design dimensions except measured
  // headroom, but even that should not be inferred without an explicit request.
  const stairParams = modelPatch.stairParams
    ? Object.fromEntries(
        Object.entries(modelPatch.stairParams).filter(
          ([, value]) => typeof value !== "number" || value !== 0,
        ),
      )
    : undefined;
  const ladderParams = modelPatch.ladderParams
    ? Object.fromEntries(
        Object.entries(modelPatch.ladderParams).filter(
          ([, value]) => typeof value !== "number" || value !== 0,
        ),
      )
    : undefined;
  return {
    ...modelPatch,
    ...(stairParams ? { stairParams } : {}),
    ...(ladderParams ? { ladderParams } : {}),
  };
}

export function formatDesignPatchSummary(
  patch: ProjectParametersPatch | undefined,
  units: EngineeringUnits,
  displayUnit?: LengthUnit,
): string {
  const dimensions: string[] = [];
  const stairDimensions = [
    ["totalRise", "total rise"],
    ["totalRun", "total run"],
    ["width", "stair width"],
    ["landingLength", "landing length"],
    ["spiralRadius", "spiral radius"],
    ["headroomCeilingHeight", "ceiling height"],
    ["headroomClearance", "headroom clearance"],
    ["balusterSpacingMax", "maximum baluster spacing"],
  ] as const;
  for (const [key, label] of stairDimensions) {
    const value = patch?.stairParams?.[key];
    if (typeof value === "number") {
      dimensions.push(`${label}: ${formatLength(value, units, displayUnit)}`);
    }
  }
  const workingHeight = patch?.ladderParams?.workingHeight;
  if (typeof workingHeight === "number") {
    dimensions.push(
      `working height: ${formatLength(workingHeight, units, displayUnit)}`,
    );
  }
  return dimensions.length > 0
    ? `Updated ${dimensions.join("; ")}.`
    : `Project dimensions are in ${lengthUnitLabel(units, displayUnit)}.`;
}

export type OfflineIntent = { kind: "audit" } | { kind: "patch"; patch: ProjectParametersPatch } | { kind: "none" };

/** Decides what an offline request means: a code audit, a parameter update, or nothing recognisable. */
export function interpretOfflineRequest(request: string, state: Pick<ProjectState, "units">): OfflineIntent {
  if (/\b(audit|compliance|safe|safety|code check)\b/i.test(request)) return { kind: "audit" };
  const patch = parseOfflineDesignRequest(request, state);
  return patch ? { kind: "patch", patch } : { kind: "none" };
}

export const OFFLINE_HELP =
  "I couldn't identify a supported parameter. Try “set rise to 108 inches, run to 120 inches, L-shaped” or “ladder working height 12 feet.”";

const CHIP_LABELS: Record<string, string> = {
  style: "style",
  totalRise: "total rise",
  totalRun: "total run",
  width: "width",
  landingLength: "landing length",
  spiralRadius: "spiral radius",
  spiralTurns: "spiral turns",
  railingRunOverride: "railing run",
  headroomCeilingHeight: "ceiling height",
  headroomClearance: "headroom",
  balusterSpacingMax: "max baluster gap",
  workingHeight: "working height",
  ladderType: "ladder type",
  surfaceType: "surface",
};
const LENGTH_KEYS = new Set(["totalRise", "totalRun", "width", "landingLength", "spiralRadius", "railingRunOverride", "headroomCeilingHeight", "headroomClearance", "balusterSpacingMax", "workingHeight"]);

/** One short label per field a patch sets, for the "applied" chips: `total rise: 108 in`, `style: spiral`. */
export function patchChips(patch: ProjectParametersPatch | undefined, units: EngineeringUnits, displayUnit?: LengthUnit): string[] {
  if (!patch) return [];
  const chips: string[] = [];
  if (patch.projectType) chips.push(`type: ${patch.projectType}`);
  if (patch.units) chips.push(`units: ${patch.units}`);
  for (const group of [patch.stairParams, patch.ladderParams] as Array<Record<string, unknown> | undefined>) {
    for (const [key, value] of Object.entries(group ?? {})) {
      const label = CHIP_LABELS[key] ?? key;
      if (value === null) chips.push(`${label}: not set`);
      else if (typeof value === "number" && LENGTH_KEYS.has(key)) chips.push(`${label}: ${formatLength(value, units, displayUnit)}`);
      else chips.push(`${label}: ${String(value)}`);
    }
  }
  return chips;
}
