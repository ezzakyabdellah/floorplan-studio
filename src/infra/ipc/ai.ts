import { z } from "zod";
import { call } from "./client";
import { createChunkChannel } from "./channel";
import {
  aiLogEntrySchema,
  aiModelCatalogSchema,
  aiResultSchema,
  aiStatusSchema,
  type AiGenerateRequest,
} from "../../domain/ai/ai.schema";

export async function aiGenerate(req: AiGenerateRequest, onChunk: (chunk: string) => void) {
  const channel = await createChunkChannel(onChunk);
  return call("ai_generate", { req, onChunk: channel }, aiResultSchema);
}

export const aiCancel = (requestId: string) => call("ai_cancel", { requestId }, z.boolean());

export const aiStatus = () => call("ai_status", undefined, aiStatusSchema);

export const aiListModels = () => call("ai_list_models", undefined, aiModelCatalogSchema);

export const aiLogList = (limit?: number, before?: number) =>
  call("ai_log_list", { query: { limit: limit ?? null, before: before ?? null } }, z.array(aiLogEntrySchema));

export const aiLogExport = (path: string) => call("ai_log_export", { path }, z.null());

export const aiLogImportLegacy = (localStorageText: string | null) =>
  call("ai_log_import_legacy", { localStorageText }, z.number().int());

/** Records an error the app detected itself (for example invalid model output) in the AI log. */
export const aiLogRecordError = (operation: string, message: string, provider?: string, model?: string) =>
  call("ai_log_record_error", { operation, provider: provider ?? null, model: model ?? null, message }, z.null());
