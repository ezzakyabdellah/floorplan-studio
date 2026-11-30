import { ok, type Result } from "../domain/shared/result";
import { defaultWorkshopNotes } from "../domain/production/shopSheet/defaultNotes";
import { WORKSHOP_NOTES_SCHEMA } from "../domain/production/shopSheet/notesSchema";
import { validateWorkshopNotes } from "../domain/production/shopSheet/notesValidation";
import type { WorkshopNotes } from "../domain/production/shopSheet/types";
import type { ProjectState } from "../domain/stairs/types";
import { aiLogRecordError } from "../infra/ipc/ai";
import { extractJson, generateJsonText, type GenerateOptions } from "./ai/aiClient";

export type WorkshopNotesOptions = Pick<GenerateOptions, "signal" | "model" | "timeoutMs">;
export type WorkshopNotesResult = { notes: WorkshopNotes; source: "local-model" | "offline-default"; provider?: string; model?: string };

export const WORKSHOP_NOTES_OPERATION = "workshop-assembly-notes";
const VALIDATION_OPERATION = "workshop-notes-output-validation";

function buildPrompt(project: ProjectState, fallback: WorkshopNotes): string {
  return [
    "You are a workshop note writer. Return concise assembly and cut-sequence notes as JSON.",
    "Strict safety boundary: do not calculate dimensions, angles, quantities, material capacities, or code compliance. Do not invent geometry.",
    "You may repeat a numeric value only when it matches a supplied parameter or verified metric, including the same value rounded to at most three decimal places for display. Do not invent or further calculate numbers. Do not cite codes; refer readers to the drawing labels for measurements.",
    "Do not make claims that a design is compliant or structurally adequate. Tell the user to verify site dimensions, stock, connections, and local requirements.",
    "Use the supplied cut reference measurements as references only; do not present the stringer hypotenuse as a final stock blank length.",
    `Project type: ${project.projectType}`,
    `Units: ${project.units}`,
    `Parameters: ${JSON.stringify({ stairParams: project.stairParams, ladderParams: project.ladderParams })}`,
    `Deterministic calculated metrics: ${JSON.stringify(project.calculatedMetrics)}`,
    `Offline note outline for context: ${JSON.stringify(fallback)}`,
  ].join("\n\n");
}

/**
 * AI-written notes when valid, the deterministic default otherwise. Only a user cancel is an error:
 * an unavailable provider or an invalid/invented-number answer keeps the default notes.
 */
export async function generateWorkshopNotes(project: ProjectState, options: WorkshopNotesOptions = {}): Promise<Result<WorkshopNotesResult>> {
  const fallback = defaultWorkshopNotes(project);
  const offline: WorkshopNotesResult = { notes: fallback, source: "offline-default" };
  const response = await generateJsonText(buildPrompt(project, fallback), WORKSHOP_NOTES_SCHEMA as unknown as Record<string, unknown>, {
    ...options,
    operation: WORKSHOP_NOTES_OPERATION,
  });
  if (!response.ok) return response.error.code === "CANCELLED" ? response : ok(offline);

  const { text, provider, model } = response.value;
  try {
    const notes = validateWorkshopNotes(extractJson(text), project);
    return ok({ notes, source: "local-model", provider, model });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The local model returned malformed workshop-note JSON.";
    await aiLogRecordError(VALIDATION_OPERATION, message, provider, model).catch(() => undefined);
    return ok(offline);
  }
}
