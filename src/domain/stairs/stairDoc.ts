import { z } from "zod";
import { DomainError } from "../shared/errors";
import { createDefaultProjectState, loadProjectState, toStairDoc, type StairDoc } from "./normalize";

export type { StairDoc };

/**
 * Loose structural schema for crossing the IPC boundary. Field-level validation and rounding is done by
 * the stair normalizer (`parseStairDoc`), whose messages are user-facing.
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

/**
 * Re-validates a stored stair document through the normalizer. Derived values (`calculatedMetrics`) are
 * dropped and recomputed by the store. Unsupported documents throw "Saved project has an unsupported format."
 */
export function parseStairDoc(raw: unknown): StairDoc {
  try {
    return toStairDoc(loadProjectState(raw));
  } catch (error) {
    if (error instanceof RangeError) throw new DomainError("VALIDATION", error.message);
    throw error;
  }
}

export function createDefaultStairDoc(): StairDoc {
  return toStairDoc(createDefaultProjectState());
}
