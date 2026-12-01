import { AppError } from "../domain/shared/errors";
import { err, ok, type Result } from "../domain/shared/result";
import { critiqueFloorPlanLayout } from "../domain/layout/critique";
import { deterministicCorrection } from "../domain/layout/corrector";
import { checkIntent, extractIntent, gateMessage, type BriefIntent } from "../domain/layout/intent";
import { assertCirculationRules, defaultWindowCounts } from "../domain/layout/rules";
import { runComplianceChecks } from "../domain/floorplan/compliance";
import {
  logDiagnostics,
  makeGeneratedPlan,
  parseGeneratedFloorPlan,
  parsePastedFloorPlan,
  type GeneratedFloorPlan,
} from "../domain/layout/generatedPlan";
import {
  BRIEF_MAX_LENGTH,
  PASS_TOKENS,
  buildCorrectionPrompt,
  buildLinksPrompt,
  buildRepairPrompt,
  buildRoomProgramPrompt,
  validateBrief,
} from "../domain/layout/prompts";
import { applyRepairPatch, patchChangesPlan, validateRepairPatch } from "../domain/layout/repair";
import {
  LINKS_SCHEMA,
  REPAIR_PATCH_SCHEMA,
  ROOM_PROGRAM_SCHEMA,
  assembleSemanticPlan,
  normalizeCollapsedZones,
  parseJson,
  validateLinks,
  validateRoomProgram,
} from "../domain/layout/semanticPlan.schema";
import { solveFloorPlanLayout, type SemanticFloorPlan } from "../domain/layout/solver";
import { generateJsonText, type GenerateOptions } from "./ai/aiClient";

export { BRIEF_MAX_LENGTH };

export type GenerationOptions = Pick<GenerateOptions, "signal" | "onChunk" | "onRetryLimit" | "onTimeout" | "model" | "numContext" | "timeoutMs">;

const ATTEMPTS_PER_BATCH = 5;
const MAX_REPAIRS = 2;
const DEFAULT_NUM_CONTEXT = 8192;
const DEFAULT_TIMEOUT_MS = 300_000;

const cancelled = () => new AppError("CANCELLED", "Floor plan generation was cancelled.");
const isCancel = (e: unknown) => e instanceof AppError && e.code === "CANCELLED";
const message = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/**
 * One schema-constrained pass. Each failed attempt is retried with a correction prompt carrying the exact
 * validation error and the previous output; after a failed batch the user decides whether to continue.
 */
async function generateStructuredPass<T>(
  prompt: string,
  schema: Record<string, unknown>,
  validate: (value: unknown) => T,
  options: GenerationOptions,
  operation: string,
  numPredict: number,
): Promise<T> {
  let currentPrompt = prompt;
  let previousOutput = "";
  let attempt = 0;
  let batch = 1;

  for (;;) {
    attempt += 1;
    options.onChunk?.(`\n[${operation}: attempt ${attempt}/${ATTEMPTS_PER_BATCH}]\n`);
    let output = "";
    let failure: string;
    try {
      const response = await generateJsonText(currentPrompt, schema, {
        ...options,
        numPredict,
        maxOutputTokens: numPredict,
        temperature: 0.1,
        operation: `floorplan-${operation}`,
      });
      if (!response.ok) {
        // A provider or transport error counts as a failed attempt, like malformed output does.
        if (isCancel(response.error) || options.signal?.aborted) throw cancelled();
        failure = response.error.message;
      } else {
        output = response.value.text;
        previousOutput = output;
        return validate(parseJson(output, operation));
      }
    } catch (error) {
      if (isCancel(error) || options.signal?.aborted) throw cancelled();
      console.error(`[Floor plan ${operation}] Attempt ${attempt}/${ATTEMPTS_PER_BATCH} failed.`, error);
      failure = message(error, "Unknown structured-output error.");
    }

    if (attempt < ATTEMPTS_PER_BATCH) {
      currentPrompt = buildCorrectionPrompt(prompt, output || previousOutput, failure, operation);
      continue;
    }

    const shouldContinue = await options.onRetryLimit?.({ stage: operation, attempts: attempt, batch, error: failure });
    if (!shouldContinue) throw new Error(`Stopped after ${attempt} failed attempts for ${operation}. ${failure}`);
    batch += 1;
    attempt = 0;
    options.onChunk?.(`\n[Continuing ${operation}, retry batch ${batch}]\n`);
    currentPrompt = buildCorrectionPrompt(prompt, previousOutput, failure, operation);
  }
}

/** Solves, critiques, and (at most twice) asks the model for a minimal patch to fix geometry issues. */
async function solveWithBoundedRepair(initialPlan: SemanticFloorPlan, options: GenerationOptions, intent: BriefIntent = {}): Promise<GeneratedFloorPlan> {
  let plan = initialPlan;
  let solved = solveFloorPlanLayout(plan);
  let diagnostics = critiqueFloorPlanLayout(plan, solved);
  const repairWarnings: string[] = [];

  // Cheap, local, no model round trip: try zone changes that reduce the critique findings first.
  if (diagnostics.length > 0) {
    const corrected = deterministicCorrection(plan, solved, diagnostics);
    if (corrected) {
      options.onChunk?.(`\n[Local layout correction: ${corrected.changes.join("; ")}]\n`);
      ({ plan, solved, diagnostics } = corrected);
    }
  }

  for (let retry = 1; diagnostics.length > 0 && retry <= MAX_REPAIRS; retry += 1) {
    logDiagnostics(diagnostics);
    options.onChunk?.(`\n[Layout critique: repair ${retry}/${MAX_REPAIRS}]\n`);
    try {
      const patch = await generateStructuredPass(
        buildRepairPrompt(retry, plan, solved, diagnostics),
        REPAIR_PATCH_SCHEMA,
        (value) => validateRepairPatch(value, plan),
        options,
        `layout-repair-${retry}`,
        PASS_TOKENS.repair,
      );
      if (!patchChangesPlan(plan, patch)) {
        repairWarnings.push(`Layout repair ${retry} returned no changes, so the current layout was kept.`);
        break;
      }
      plan = applyRepairPatch(plan, patch, repairWarnings);
      solved = solveFloorPlanLayout(plan);
      diagnostics = critiqueFloorPlanLayout(plan, solved);
    } catch (error) {
      if (isCancel(error) || options.signal?.aborted) throw cancelled();
      console.error(`[Floor plan repair ${retry}]`, error);
      repairWarnings.push(`Layout repair ${retry} could not be applied: ${message(error, "invalid repair response")}`);
      break;
    }
  }

  logDiagnostics(diagnostics);

  // The same deterministic checks the editor shows, run on the generated walls, plus the brief's intent.
  const compliance = runComplianceChecks(solved.walls, solved.openings)
    .checks.filter((check) => check.status !== "pass")
    .map((check) => `[${check.code}] ${check.detail}${check.fix ? ` ${check.fix}` : ""}`);
  const intentNotes = checkIntent(intent, { rooms: solved.rooms.map((room) => ({ type: room.type, area_m2: room.width_m * room.height_m })) }).map((finding) => finding.message);

  return makeGeneratedPlan(solved, [...diagnostics.map((d) => d.message), ...repairWarnings, ...compliance, ...intentNotes], plan);
}

async function generatePlan(request: string, options: GenerationOptions): Promise<GeneratedFloorPlan> {
  const intent = extractIntent(request);
  const program = normalizeCollapsedZones(
    await generateStructuredPass(
      buildRoomProgramPrompt(request),
      ROOM_PROGRAM_SCHEMA,
      (value) => {
        const candidate = validateRoomProgram(value);
        // Gate on what the brief actually asked for (room counts, total area) so a miss is corrected here.
        const problem = gateMessage(checkIntent(intent, candidate));
        if (problem) throw new Error(`room program does not match the brief. ${problem}`);
        return candidate;
      },
      options,
      "pass-1-room-program",
      PASS_TOKENS.program,
    ),
  );
  options.onChunk?.("\n[Room program validated.]\n");

  const links = await generateStructuredPass(
    buildLinksPrompt(request, program),
    LINKS_SCHEMA,
    (value) => {
      const validated = validateLinks(value, program);
      assertCirculationRules(program, validated);
      return validated;
    },
    options,
    "pass-2-circulation",
    PASS_TOKENS.links,
  );
  options.onChunk?.("\n[Connected room graph validated.]\n");

  // Windows follow from room function and size, so they are derived rather than asked of the model.
  const rooms = defaultWindowCounts(program);
  return solveWithBoundedRepair(assembleSemanticPlan(program, links, rooms), options, intent);
}

function toResult<T>(fn: () => T): Result<T> {
  try {
    return ok(fn());
  } catch (error) {
    return err(error instanceof AppError ? error : new AppError("VALIDATION", message(error, "Could not read that floor plan.")));
  }
}

/** Generates a plan from a brief through three validated AI passes, the layout solver, and bounded repair. */
export async function generateFloorPlanFromPrompt(request: string, options: GenerationOptions = {}): Promise<Result<GeneratedFloorPlan>> {
  try {
    const brief = validateBrief(request);
    const plan = await generatePlan(brief, {
      ...options,
      numContext: options.numContext ?? DEFAULT_NUM_CONTEXT,
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    });
    return ok(plan);
  } catch (error) {
    if (!isCancel(error)) console.error("[Floor plan generation]", error);
    return err(error instanceof AppError ? error : new AppError("VALIDATION", message(error, "Could not generate a floor plan.")));
  }
}

/** A semantic plan pasted as JSON: no AI passes, no repair. */
export const parsePastedPlan = (text: string) => toResult(() => parsePastedFloorPlan(text));

/** A strict semantic plan (no entrance fallback). */
export const parseSemanticPlan = (text: string) => toResult(() => parseGeneratedFloorPlan(text));
