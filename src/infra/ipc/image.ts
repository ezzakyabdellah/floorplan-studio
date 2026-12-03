import { z } from "zod";
import { call } from "./client";

export const hfStatusSchema = z.object({
  configured: z.boolean(),
  source: z.enum(["env", "keyring", "none"]),
  model: z.string(),
});
export type HfStatus = z.infer<typeof hfStatusSchema>;

export const imageResultSchema = z.object({ dataBase64: z.string(), mime: z.string(), model: z.string() });
export type ImageResult = z.infer<typeof imageResultSchema>;

export type ImageBackend = "huggingface" | "gemini";
export type ImageGenerateRequest = { requestId: string; backend: ImageBackend; prompt: string; references: string[]; width: number; height: number; timeoutMs?: number };

export const hfStatus = () => call("hf_status", undefined, hfStatusSchema);
export const hfSetToken = (token: string) => call("hf_set_token", { token }, hfStatusSchema);
export const hfClearToken = () => call("hf_clear_token", undefined, hfStatusSchema);

export const aiGenerateImage = (req: ImageGenerateRequest) =>
  call("ai_generate_image", { req: { ...req, timeoutMs: req.timeoutMs ?? null } }, imageResultSchema);
