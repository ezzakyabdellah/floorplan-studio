import { err, ok, type Result } from "../domain/shared/result";
import { ADVISOR_DISCLAIMER, ADVISOR_SCHEMA, offlineCostAdvice, offlineStructuralAdvice, sanitizeAdvice, type AdvisorResult } from "../domain/production/advisors";
import type { MaterialLine } from "../domain/production/bom";
import { estimateIllustrativeMaterialCost } from "../domain/production/costEstimate";
import type { ProjectState } from "../domain/stairs/types";
import { aiLogRecordError } from "../infra/ipc/ai";
import { loadAiStatus } from "./ai/aiAdminService";
import { extractJson, generateJsonText, type GenerateOptions } from "./ai/aiClient";

export type AdvisorOptions = Pick<GenerateOptions, "signal" | "model" | "timeoutMs">;

export const STRUCTURAL_OPERATION = "stairs-structural-advisor";
export const COST_OPERATION = "stairs-material-cost-advisor";

const offline = (advice: string[]): AdvisorResult => ({ source: "offline", advice, disclaimer: ADVISOR_DISCLAIMER });

/**
 * Offline when no provider is online (no AI call). Otherwise one model call; an unavailable provider or an invalid
 * answer falls back to the offline advice (validation failures are logged). Only a user cancel is an error.
 */
async function advise(operation: string, prompt: string, fallback: string[], options: AdvisorOptions): Promise<Result<AdvisorResult>> {
  const status = await loadAiStatus();
  if (!status.ok || !status.value.online) return ok(offline(fallback));

  const response = await generateJsonText(prompt, ADVISOR_SCHEMA as unknown as Record<string, unknown>, { ...options, operation });
  if (!response.ok) return response.error.code === "CANCELLED" ? err(response.error) : ok(offline(fallback));

  const { text, provider, model } = response.value;
  try {
    const advice = sanitizeAdvice(extractJson(text));
    return ok({ source: "local-model", advice: advice.length ? advice : fallback, disclaimer: ADVISOR_DISCLAIMER });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The local model returned an invalid advisor response.";
    await aiLogRecordError(`${operation}-output-validation`, message, provider, model).catch(() => undefined);
    return ok(offline(fallback));
  }
}

export function structural(project: ProjectState, options: AdvisorOptions = {}): Promise<Result<AdvisorResult>> {
  const facts = {
    projectType: project.projectType,
    units: project.units,
    style: project.stairParams.style,
    stair: project.stairParams,
    ladder: project.ladderParams,
    deterministicMetrics: project.calculatedMetrics,
  };
  const prompt = [
    "You are an advisory-only construction checklist assistant.",
    "Do not calculate loads, capacities, spans, code compliance, or member sizes.",
    "Use only provided deterministic facts. Never present a guess as verified.",
    'Return JSON exactly as {"advice":["..."]} with 3 to 6 concise, cautious suggestions.',
    "Explicitly direct the user to a qualified structural professional for load, deflection, connection, bearing, and material-grade decisions.",
    "Plain text only; do not contradict the deterministic metrics.",
    `Verified project facts: ${JSON.stringify(facts)}`,
  ].join("\n");
  return advise(STRUCTURAL_OPERATION, prompt, offlineStructuralAdvice(project), options);
}

export function costSourcing(project: ProjectState, lines: MaterialLine[], options: AdvisorOptions = {}): Promise<Result<AdvisorResult>> {
  const estimate = estimateIllustrativeMaterialCost(lines);
  const context = {
    projectType: project.projectType,
    units: project.units,
    materialLines: lines.map(({ item, material, quantity, unit, cutLength, stockProfile }) => ({ item, material, quantity, unit, cutLength, stockProfile })),
    deterministicIllustrativeRange: estimate,
  };
  const prompt = [
    "You are an advisory-only materials sourcing assistant.",
    "Do not invent live prices, suppliers, availability, or quotations. Do not change or recompute the provided estimate.",
    'Return JSON exactly as {"advice":["..."]} with 3 to 6 practical sourcing suggestions.',
    "State that prices are illustrative and require local quotes. Do not authorize substitutions that change structural design.",
    "Plain text only; do not contradict the deterministic estimate.",
    `Verified project/BOM and deterministic estimate: ${JSON.stringify(context)}`,
  ].join("\n");
  return advise(COST_OPERATION, prompt, offlineCostAdvice(estimate), options);
}
