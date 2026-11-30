import { z } from "zod";

export const inspectionAnswerSchema = z.enum(["unchecked", "pass", "fail", "na"]);
export const inspectionOverallSchema = z.enum(["pass", "fail", "incomplete"]);

export const inspectionItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  citation: z.string(),
  answer: inspectionAnswerSchema,
  note: z.string(),
});

export const inspectionRecordSchema = z.object({
  id: z.string(),
  projectName: z.string(),
  projectType: z.enum(["staircase", "ladder"]),
  inspector: z.string(),
  inspectedAt: z.string(),
  items: z.array(inspectionItemSchema),
  overall: inspectionOverallSchema,
});

export const LEGACY_INSPECTIONS_KEY = "floorplan-studio-safety-inspections-v1";
