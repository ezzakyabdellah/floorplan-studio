import { z } from "zod";
import type { AuditReport, ProjectParametersPatch } from "./types";
export const updateDesignParametersSchema = {
  type: "object",
  properties: {
    projectType: { type: "string", enum: ["staircase", "ladder"] },
    units: { type: "string", enum: ["imperial", "metric"] },
    stairParams: {
      type: "object",
      properties: {
        style: {
          type: "string",
          enum: ["straight", "l-shaped", "u-shaped", "spiral"],
        },
        totalRise: { type: "number" },
        totalRun: { type: "number" },
        width: { type: "number" },
        landingLength: { type: "number" },
        spiralRadius: { type: "number" },
        spiralTurns: { type: "number" },
        railingRunOverride: { type: ["number", "null"] },
        headroomCeilingHeight: { type: "number" },
        headroomClearance: { type: ["number", "null"] },
        balusterSpacingMax: { type: "number" },
      },
      additionalProperties: false,
    },
    ladderParams: {
      type: "object",
      properties: {
        workingHeight: { type: "number" },
        ladderType: {
          type: "string",
          enum: ["extension", "single", "step"],
        },
        surfaceType: {
          type: "string",
          enum: ["concrete", "wood", "soil", "other"],
        },
      },
      additionalProperties: false,
    },
  },
  additionalProperties: false,
} as const;

export const DESIGN_TOOL_SCHEMAS = [
  {
    name: "updateDesignParameters",
    description:
      "Apply explicitly requested staircase or ladder design parameters. Never calculate geometry or code compliance.",
    parameters: updateDesignParametersSchema,
  },
  {
    name: "auditBuildingCode",
    description:
      "Run the deterministic building-code audit on the current calculated project state.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
] as const;

export function designResponseFormat() {
  return {
    type: "object",
    properties: {
      tool: {
        type: "string",
        enum: ["updateDesignParameters", "auditBuildingCode"],
      },
      arguments: updateDesignParametersSchema,
      message: { type: "string" },
    },
    required: ["tool", "arguments", "message"],
  };
}

export type DesignToolCall =
  | { tool: "updateDesignParameters"; arguments: ProjectParametersPatch }
  | { tool: "auditBuildingCode"; arguments: Record<string, never> };

export type CopilotResult = {
  response: string;
  patch?: ProjectParametersPatch;
  audit?: AuditReport;
  source: "local-model" | "offline-parser";
  provider?: string;
  model?: string;
};

// Mirrors the JSON schema above. Unknown keys are stripped (additionalProperties: false). A bad field inside
// stairParams/ladderParams is dropped on its own; a bad projectType/units rejects the whole call.
const finite = z.number().finite();
const lenient = <T extends z.ZodTypeAny>(schema: T) => schema.optional().catch(undefined);

const stairParamsSchema = z.object({
  style: lenient(z.enum(["straight", "l-shaped", "u-shaped", "spiral"])),
  totalRise: lenient(finite),
  totalRun: lenient(finite),
  width: lenient(finite),
  landingLength: lenient(finite),
  spiralRadius: lenient(finite),
  spiralTurns: lenient(finite),
  railingRunOverride: lenient(finite.nullable()),
  headroomCeilingHeight: lenient(finite),
  headroomClearance: lenient(finite.nullable()),
  balusterSpacingMax: lenient(finite),
});

const ladderParamsSchema = z.object({
  workingHeight: lenient(finite),
  ladderType: lenient(z.enum(["extension", "single", "step"])),
  surfaceType: lenient(z.enum(["concrete", "wood", "soil", "other"])),
});

const updateArgumentsSchema = z.object({
  projectType: z.enum(["staircase", "ladder"]).optional(),
  units: z.enum(["imperial", "metric"]).optional(),
  stairParams: lenient(stairParamsSchema),
  ladderParams: lenient(ladderParamsSchema),
});

const envelopeSchema = z.object({
  tool: z.enum(["updateDesignParameters", "auditBuildingCode"]),
  arguments: z.object({}).passthrough(),
  message: z.unknown().optional(),
});

function definedOnly<T extends Record<string, unknown>>(value: T | undefined): Partial<T> | undefined {
  if (!value) return undefined;
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  return entries.length ? (Object.fromEntries(entries) as Partial<T>) : undefined;
}

/**
 * Validates model output into a tool call. Returns null for anything that is not a valid call (the caller then
 * falls back to the offline parser); never returns a partially invalid patch.
 */
export function parseDesignToolCall(raw: unknown): { toolCall: DesignToolCall; message: string } | null {
  const envelope = envelopeSchema.safeParse(raw);
  if (!envelope.success) return null;
  const message = typeof envelope.data.message === "string" && envelope.data.message.trim() ? envelope.data.message.trim() : "I extracted the requested design update.";
  if (envelope.data.tool === "auditBuildingCode") return { toolCall: { tool: "auditBuildingCode", arguments: {} }, message };

  const args = updateArgumentsSchema.safeParse(envelope.data.arguments);
  if (!args.success) return null;
  const patch: ProjectParametersPatch = {};
  if (args.data.projectType) patch.projectType = args.data.projectType;
  if (args.data.units) patch.units = args.data.units;
  const stairParams = definedOnly(args.data.stairParams);
  if (stairParams) patch.stairParams = stairParams;
  const ladderParams = definedOnly(args.data.ladderParams);
  if (ladderParams) patch.ladderParams = ladderParams;
  return { toolCall: { tool: "updateDesignParameters", arguments: patch }, message };
}
