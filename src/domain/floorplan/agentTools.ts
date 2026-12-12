import { DomainError } from "../shared/errors";
import type { IdGenerator } from "../shared/ids";
import { COMPLIANCE_CODES, runComplianceChecks } from "./compliance";
import { parsePlanText, serializePlanText } from "./planText";
import { buildPlanContext } from "./planContext";
import { parseSceneFile, serializeSceneFile } from "./sceneFile";
import type { FloorPlanDoc } from "./types";

/**
 * Headless tools over a plan, shared by the CLI and the MCP server. Pure: input text in, text out.
 * A plan may be given as plan text ("floorplan v1 ...") or as scene-file JSON.
 */

export type AgentTool = {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required: string[] };
  run: (args: Record<string, unknown>, newId: IdGenerator) => string;
};

export function loadPlan(input: string, newId: IdGenerator): FloorPlanDoc {
  return input.trimStart().startsWith("{") ? parseSceneFile(input, newId) : parsePlanText(input, newId);
}

function planArg(args: Record<string, unknown>): string {
  const plan = args.plan;
  if (typeof plan !== "string" || plan.trim() === "") throw new DomainError("VALIDATION", "Argument `plan` (plan text or scene JSON) is required.");
  return plan;
}

const planProperty = { plan: { type: "string", description: "The plan as plan text (floorplan v1 ...) or scene-file JSON. Units are feet." } };

const PLAN_TEXT_GRAMMAR = [
  "Plan text (units are feet; lines starting with # are comments):",
  '  floorplan v1 "Name"                         header, required first',
  "  scale 1                                     furniture scale factor",
  "  wall <id> <x1> <y1> <x2> <y2> [t=0.5] [h=8] thickness and height in feet",
  "  door|window <id> on <wallId> [at=0.5] [w=3] at = 0..1 along the wall, w = width in feet",
  "  furniture {json}                            one furniture object per line",
  "Ids containing spaces are written in double quotes.",
].join("\n");

export function buildSpec(): string {
  const codes = Object.entries(COMPLIANCE_CODES).map(([code, meaning]) => `  ${code}: ${meaning}`);
  return [PLAN_TEXT_GRAMMAR, "", "Check codes returned by audit_plan:", ...codes].join("\n");
}

export const AGENT_TOOLS: AgentTool[] = [
  {
    name: "plan_spec",
    description: "Read this first: the plan text grammar and every check code audit_plan can return.",
    inputSchema: { type: "object", properties: {}, required: [] },
    run: () => buildSpec(),
  },
  {
    name: "audit_plan",
    description:
      "Run the deterministic checks (door egress width, wall connectivity, room reachability from the entrance). Returns JSON with coded findings, each with a suggested fix.",
    inputSchema: { type: "object", properties: planProperty, required: ["plan"] },
    run: (args, newId) => {
      const doc = loadPlan(planArg(args), newId);
      return JSON.stringify(runComplianceChecks(doc.walls, doc.openings), null, 2);
    },
  },
  {
    name: "describe_plan",
    description: "Describe a plan in text: rule results, detected rooms with areas and door connections, wall and opening geometry.",
    inputSchema: { type: "object", properties: planProperty, required: ["plan"] },
    run: (args, newId) => {
      const doc = loadPlan(planArg(args), newId);
      return buildPlanContext(doc.walls, doc.openings);
    },
  },
  {
    name: "convert_plan",
    description: "Convert a plan between plan text and scene-file JSON.",
    inputSchema: {
      type: "object",
      properties: { ...planProperty, to: { type: "string", enum: ["text", "json"], description: "Target format." } },
      required: ["plan", "to"],
    },
    run: (args, newId) => {
      const doc = loadPlan(planArg(args), newId);
      if (args.to === "json") return serializeSceneFile(doc);
      if (args.to === "text") return serializePlanText(doc);
      throw new DomainError("VALIDATION", 'Argument `to` must be "text" or "json".');
    },
  },
];

export function runAgentTool(name: string, args: Record<string, unknown>, newId: IdGenerator): { text: string; isError: boolean } {
  const tool = AGENT_TOOLS.find((candidate) => candidate.name === name);
  if (!tool) return { text: `Unknown tool "${name}".`, isError: true };
  try {
    return { text: tool.run(args, newId), isError: false };
  } catch (error) {
    return { text: error instanceof Error ? error.message : String(error), isError: true };
  }
}
