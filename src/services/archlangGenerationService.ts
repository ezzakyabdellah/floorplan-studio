import { archlangToPlan } from "../domain/archlang/convert";
import { emitArchlang } from "../domain/archlang/emit";
import { dropFailingOpenings, fixRoomClauseOrder, stripSlashComments } from "../domain/archlang/heal";
import { describeLayoutProblems, resolveLayout } from "../domain/archlang/layout";
import { buildArchlangCorrection, buildArchlangPrompt, extractArchSource, type PromptIssue } from "../domain/archlang/prompts";
import { runComplianceChecks } from "../domain/floorplan/compliance";
import type { GeneratedFloorPlan } from "../domain/layout/generatedPlan";
import { checkIntent, extractIntent } from "../domain/layout/intent";
import { validateBrief } from "../domain/layout/prompts";
import { AppError } from "../domain/shared/errors";
import { createId } from "../domain/shared/ids";
import { err, ok, type Result } from "../domain/shared/result";
import { applyArchFixes, compileArch, type ArchIssue } from "../infra/archlang/compiler";
import { generateText, type GenerateOptions } from "./ai/aiClient";
import { generateFloorPlanFromPrompt, type GenerationOptions } from "./floorPlanGenerationService";

export type ArchlangGenerationOptions = Pick<GenerateOptions, "signal" | "onChunk" | "model" | "numContext" | "timeoutMs">;

export type ArchlangGeneratedPlan = GeneratedFloorPlan & { source: string };

const MAX_ATTEMPTS = 6;
const MAX_HEAL_PASSES = 4;
const DEFAULT_NUM_CONTEXT = 8192;
const DEFAULT_TIMEOUT_MS = 300_000;

/** Lint warnings that mean the layout is wrong (drive another correction round). The rest are advisory. */
const STRUCTURAL = /UNREACHABLE|VIA_PRIVATE|OFF_WALL|OVERLAP|NIB|NEAR_CORNER|WET_ROOM_DOOR|NO_ENTRANCE|NO_WINDOW/;

const cancelled = () => new AppError("CANCELLED", "Floor plan generation was cancelled.");

type Healed = { source: string; compiled: Awaited<ReturnType<typeof compileArch>>; notes: string[] };

/**
 * Compiles model-written source, fixing what can be fixed without the model: `//` comments, the compiler's own
 * machine-applicable fixes (such as an `align` on the wrong axis), and openings that cannot stand where they were
 * put (dropped and reported). Rooms that overlap or syntax errors are never touched; those go back to the model.
 */
async function compileHealed(extracted: string): Promise<Healed> {
  const notes: string[] = [];
  const ordered = fixRoomClauseOrder(stripSlashComments(extracted));
  if (ordered.changed > 0) notes.push(`Reordered the clauses on ${ordered.changed} room line(s) to the order ArchLang requires.`);
  let source = ordered.source;
  let compiled = await compileArch(source);
  for (let pass = 0; pass < MAX_HEAL_PASSES && !compiled.ok; pass += 1) {
    const fixed = await applyArchFixes(source);
    if (fixed.applied.length > 0 && fixed.source !== source) {
      source = fixed.source;
      notes.push(...fixed.applied.map((title) => `Applied compiler fix: ${title}.`));
    } else {
      const dropped = dropFailingOpenings(source, compiled.errors);
      if (!dropped) break;
      source = dropped.source;
      notes.push(...dropped.notes);
    }
    compiled = await compileArch(source);
  }
  return { source, compiled, notes };
}

type Candidate = { source: string; plan: ArchlangGeneratedPlan; blocking: PromptIssue[] };

/**
 * Generates a plan by having the model write ArchLang source. The compiler is the validator: its errors (with
 * line numbers) go straight back to the model, and so do layout warnings such as an unreachable room or a total
 * area that contradicts the brief. The best compiling candidate wins after at most six attempts.
 */
export async function generateFloorPlanFromArchlang(
  request: string,
  options: ArchlangGenerationOptions = {},
): Promise<Result<ArchlangGeneratedPlan>> {
  let brief: string;
  try {
    brief = validateBrief(request);
  } catch (error) {
    return err(new AppError("VALIDATION", error instanceof Error ? error.message : "Invalid brief."));
  }

  const intent = extractIntent(brief);
  let best: Candidate | null = null;
  let prompt = buildArchlangPrompt(brief);
  let lastFailure = "The model did not return any ArchLang source.";

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (options.signal?.aborted) return err(cancelled());
    options.onChunk?.(`\n[archlang: attempt ${attempt}/${MAX_ATTEMPTS}]\n`);

    const response = await generateText(prompt, {
      ...options,
      numContext: options.numContext ?? DEFAULT_NUM_CONTEXT,
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      temperature: 0.2,
      maxOutputTokens: 3072,
      numPredict: 3072,
      operation: "floorplan-archlang",
    });
    if (!response.ok) {
      if (response.error.code === "CANCELLED" || options.signal?.aborted) return err(cancelled());
      return err(response.error);
    }

    const extracted = extractArchSource(response.value.text);
    if (!extracted) {
      lastFailure = "The reply contained no `plan \"...\" { }` block.";
      prompt = buildArchlangCorrection(brief, response.value.text.slice(0, 2000), [{ message: lastFailure }], "errors");
      continue;
    }

    let healed: Healed;
    try {
      healed = await compileHealed(extracted);
    } catch (error) {
      // The compiler itself could not load or crashed: retrying the model cannot help, so say so plainly.
      console.error("[ArchLang compile]", error);
      return err(new AppError("IO", `The ArchLang compiler could not run: ${error instanceof Error ? error.message : String(error)}`));
    }
    const { source, compiled, notes: healNotes } = healed;
    if (healNotes.length > 0) options.onChunk?.(`[archlang: fixed ${healNotes.length} problem(s) locally]\n`);
    if (!compiled.ok) {
      lastFailure = compiled.errors[0]?.message ?? "The source did not compile.";
      options.onChunk?.(`[archlang: ${compiled.errors.length} compile error(s)]\n`);
      prompt = buildArchlangCorrection(brief, source, compiled.errors, "errors", describeLayoutProblems(resolveLayout(source)) ?? undefined);
      continue;
    }

    let nextId = 0;
    const converted = archlangToPlan(compiled.compiled, () => `arch-${(nextId += 1)}-${createId().slice(0, 8)}`);

    const structural: ArchIssue[] = compiled.warnings.filter((warning) => STRUCTURAL.test(warning.code ?? ""));
    const advisory = compiled.warnings.filter((warning) => !STRUCTURAL.test(warning.code ?? ""));
    const gates = checkIntent(intent, { rooms: converted.rooms.map((room) => ({ type: room.type, area_m2: room.area_m2 })) })
      .filter((finding) => finding.severity === "gate")
      .map((finding): PromptIssue => ({ message: finding.message, code: finding.code }));
    const blocking: PromptIssue[] = [...gates, ...structural];

    const compliance = runComplianceChecks(converted.walls, converted.openings)
      .checks.filter((check) => check.status !== "pass")
      .map((check) => `[${check.code}] ${check.detail}${check.fix ? ` ${check.fix}` : ""}`);

    const plan: ArchlangGeneratedPlan = {
      name: "AI Generated Floor Plan",
      walls: converted.walls,
      openings: converted.openings,
      rooms: converted.rooms,
      warnings: [...healNotes, ...blocking.map((issue) => issue.message), ...advisory.map((warning) => warning.message), ...compliance],
      source,
    };

    if (!best || blocking.length < best.blocking.length) best = { source, plan, blocking };
    if (blocking.length === 0) break;

    options.onChunk?.(`[archlang: ${blocking.length} layout issue(s), asking for a fix]\n`);
    prompt = buildArchlangCorrection(brief, source, blocking, "warnings", describeLayoutProblems(resolveLayout(source)) ?? undefined);
  }

  if (best) return ok(best.plan);
  return err(new AppError("VALIDATION", `Could not get compilable ArchLang after ${MAX_ATTEMPTS} attempts. ${lastFailure}`));
}

/** Fixture and furniture lint is noise for a plan that has no furniture yet. */
const FURNITURE_NOISE = /FIXTURE|DEFINING|^W_WC|SEAT|FURN/;

/**
 * Hybrid engine: the validated room-program passes and layout solver decide the plan (no model arithmetic),
 * the plan is written out as ArchLang source, and ArchLang's compiler independently checks it (openings on
 * walls, reachability, door clearances) and derives the walls that are returned. If the source cannot be built
 * or the compiler rejects it, the solver's own plan is returned with a warning saying why.
 */
export async function generateFloorPlanHybrid(request: string, options: GenerationOptions = {}): Promise<Result<ArchlangGeneratedPlan>> {
  const base = await generateFloorPlanFromPrompt(request, options);
  if (!base.ok) return base;
  const plan = base.value;
  const fallback = (why: string): Result<ArchlangGeneratedPlan> => ok({ ...plan, warnings: [`ArchLang drawing skipped: ${why}`, ...plan.warnings], source: "" });

  if (!plan.semantic) return fallback("the solved plan carried no room links.");
  const emitted = emitArchlang(plan.rooms, plan.semantic);
  if (!emitted.ok) return fallback(emitted.reason);

  options.onChunk?.("\n[Writing ArchLang source and compiling it]\n");
  let compiled: Awaited<ReturnType<typeof compileArch>>;
  try {
    compiled = await compileArch(emitted.source);
  } catch (error) {
    console.error("[ArchLang compile]", error);
    return fallback(`the compiler could not run (${error instanceof Error ? error.message : String(error)}).`);
  }
  if (!compiled.ok) return fallback(`the compiler rejected the generated source: ${compiled.errors[0]?.message ?? "unknown error"}`);

  let nextId = 0;
  const converted = archlangToPlan(compiled.compiled, () => `arch-${(nextId += 1)}-${createId().slice(0, 8)}`);
  const lint = compiled.warnings.filter((warning) => !FURNITURE_NOISE.test(warning.code ?? "")).map((warning) => warning.message);

  return ok({
    ...plan,
    walls: converted.walls,
    openings: converted.openings,
    warnings: [...plan.warnings, ...emitted.notes, ...lint],
    source: emitted.source,
  });
}
