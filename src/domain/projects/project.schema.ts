import { z } from "zod";

export const projectKindSchema = z.enum(["floorplan", "stair"]);
export type ProjectKind = z.infer<typeof projectKindSchema>;

export const projectSummarySchema = z.object({
  id: z.string(),
  kind: projectKindSchema,
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  revisionCount: z.number().int(),
});
export type ProjectSummary = z.infer<typeof projectSummarySchema>;

export const projectSchema = projectSummarySchema.extend({ doc: z.unknown() });
export type Project = z.infer<typeof projectSchema>;

export const revisionSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  label: z.string(),
  savedAt: z.string(),
  doc: z.unknown(),
});
export type Revision = z.infer<typeof revisionSchema>;

export const legacyImportResultSchema = z.object({ imported: z.number().int(), skipped: z.number().int() });
export type LegacyImportResult = z.infer<typeof legacyImportResultSchema>;

export const LEGACY_STAIR_LIBRARY_KEY = "floorplan-studio-stair-projects-v1";
