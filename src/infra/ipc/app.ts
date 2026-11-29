import { z } from "zod";
import { call } from "./client";

const appInfoSchema = z.object({
  version: z.string(),
  dbPath: z.string(),
  schemaVersion: z.number().int(),
});
export type AppInfo = z.infer<typeof appInfoSchema>;

export const appInfo = () => call("app_info", undefined, appInfoSchema);
export const startupError = () => call("startup_error", undefined, z.string().nullable());
