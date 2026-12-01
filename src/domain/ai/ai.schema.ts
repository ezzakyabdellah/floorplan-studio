import { z } from "zod";

export const providerSchema = z.enum(["gemini", "ollama"]);
export type Provider = z.infer<typeof providerSchema>;

export const aiResultSchema = z.object({
  text: z.string(),
  provider: providerSchema,
  model: z.string(),
  finishReason: z.string().nullish(),
  usage: z
    .object({
      promptTokens: z.number().nullish(),
      candidateTokens: z.number().nullish(),
      totalTokens: z.number().nullish(),
    })
    .nullish(),
});
export type AiResult = z.infer<typeof aiResultSchema>;

export const aiStatusSchema = z.object({
  provider: providerSchema,
  online: z.boolean(),
  models: z.array(z.string()),
  baseUrl: z.string().nullish(),
  error: z.string().nullish(),
  missingKeys: z.array(z.string()).nullish(),
});
export type AiStatus = z.infer<typeof aiStatusSchema>;

export const aiModelCatalogSchema = z.object({
  gemini: z.array(z.string()),
  geminiError: z.string().nullish(),
  ollama: z.array(z.string()),
  ollamaError: z.string().nullish(),
});
export type AiModelCatalog = z.infer<typeof aiModelCatalogSchema>;

export const aiLogEntrySchema = z.object({
  id: z.number().int(),
  ts: z.string(),
  operation: z.string(),
  provider: z.string(),
  model: z.string(),
  outcome: z.enum(["output", "error"]),
  output: z.string().nullish(),
  error: z.string().nullish(),
});
export type AiLogEntry = z.infer<typeof aiLogEntrySchema>;

/** Wire request (mirrors Rust `AiGenerateRequest`; unknown fields are rejected there). */
export type AiGenerateRequest = {
  requestId: string;
  operation: string;
  prompt: string;
  systemInstruction?: string;
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  responseJsonSchema?: Record<string, unknown>;
  numContext?: number;
  numPredict?: number;
  timeoutMs?: number;
};

export const LEGACY_AI_LOG_KEY = "floorplan-studio:ai-log";
