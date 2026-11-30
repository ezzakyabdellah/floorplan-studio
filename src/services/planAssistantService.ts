import { AppError } from "../domain/shared/errors";
import { err, ok, type Result } from "../domain/shared/result";
import type { FloorPlanDoc } from "../domain/floorplan/types";
import { buildAuditPrompt, buildQuestionPrompt, buildSystemPrompt } from "../domain/floorplan/planContext";
import { generateText, type GenerateOptions } from "./ai/aiClient";

export type AssistantReply = { text: string; provider: string; model: string };

export type AssistantOptions = Pick<GenerateOptions, "signal" | "onChunk" | "onTimeout" | "model" | "timeoutMs" | "temperature">;

type Scene = Pick<FloorPlanDoc, "walls" | "openings">;

async function run(prompt: string, operation: string, options: AssistantOptions): Promise<Result<AssistantReply>> {
  const response = await generateText(prompt, {
    ...options,
    systemInstruction: buildSystemPrompt(),
    operation,
    temperature: options.temperature ?? 0.2,
    maxOutputTokens: 2048,
    numPredict: 2048,
  });
  if (!response.ok) return response;
  return ok({ text: response.value.text, provider: response.value.provider, model: response.value.model });
}

/** Free-form Q&A about the plan. The plan is sent as text; the model never computes geometry for the app. */
export function askQuestion(question: string, doc: Scene, options: AssistantOptions = {}): Promise<Result<AssistantReply>> {
  if (!question.trim()) return Promise.resolve(err(new AppError("VALIDATION", "Ask a question about the floor plan first.")));
  return run(buildQuestionPrompt(question, doc.walls, doc.openings), "floorplan-question", options);
}

/** Advisory AI audit. The deterministic compliance panel remains the source of truth. */
export function auditWithAi(doc: Scene, options: AssistantOptions = {}): Promise<Result<AssistantReply>> {
  return run(buildAuditPrompt(doc.walls, doc.openings), "floorplan-compliance-audit", options);
}
