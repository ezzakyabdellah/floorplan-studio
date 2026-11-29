import { z } from "zod";
import { DomainError } from "../shared/errors";

/**
 * Persisted stair document: legacy `ProjectState` minus derived `calculatedMetrics`.
 * Field-level normalisation arrives with the stair-calculator plan; this guards the shape only.
 */
export const stairDocSchema = z
  .object({
    projectType: z.enum(["staircase", "ladder"]),
    units: z.enum(["imperial", "metric"]),
    displayUnit: z.string().optional(),
    stairParams: z.record(z.string(), z.unknown()),
    ladderParams: z.record(z.string(), z.unknown()),
  })
  .passthrough();

export type StairDoc = z.infer<typeof stairDocSchema>;

export function parseStairDoc(raw: unknown): StairDoc {
  const parsed = stairDocSchema.safeParse(raw);
  if (!parsed.success) throw new DomainError("VALIDATION", "Saved project has an unsupported format.");
  const { calculatedMetrics: _derived, ...doc } = parsed.data as StairDoc & { calculatedMetrics?: unknown };
  void _derived;
  return doc as StairDoc;
}

export function createDefaultStairDoc(): StairDoc {
  return { projectType: "staircase", units: "imperial", displayUnit: "in", stairParams: {}, ladderParams: {} };
}
