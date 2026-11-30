import { AppError } from "../domain/shared/errors";
import { err, ok, type Result } from "../domain/shared/result";
import { runBuildingCodeAudit } from "../domain/stairs/audit";
import { constrainToExplicitRequest, interpretOfflineRequest, OFFLINE_HELP, parseOfflineDesignRequest } from "../domain/stairs/copilotParser";
import { DESIGN_TOOL_SCHEMAS, designResponseFormat, parseDesignToolCall, type CopilotResult } from "../domain/stairs/copilotTools";
import type { AuditReport, ProjectState } from "../domain/stairs/types";
import { aiLogRecordError } from "../infra/ipc/ai";
import { loadAiStatus } from "./ai/aiAdminService";
import { extractJson, generateJsonText, type GenerateOptions } from "./ai/aiClient";

export type CopilotOptions = Pick<GenerateOptions, "signal" | "model" | "timeoutMs">;

export const COPILOT_OPERATION = "stairs-design-copilot";
const VALIDATION_OPERATION = "stairs-design-copilot-output-validation";
const FALLBACK_PREFIX = "AI provider unavailable for this request; used the offline parameter parser. ";

const auditResponse = (audit: AuditReport) =>
  `Deterministic audit complete: ${audit.passCount} passed, ${audit.failCount} failed, ${audit.warningCount} warnings.`;

/** Everything the model may do is: set explicit parameters, or ask for the deterministic audit. */
function buildPrompt(request: string, state: ProjectState): string {
  const explicit = parseOfflineDesignRequest(request, state);
  const unit = (explicit?.units ?? state.units) === "metric" ? "mm" : "in";
  const schemas = DESIGN_TOOL_SCHEMAS.map((tool) => JSON.stringify(tool)).join("\n");
  return [
    "You are a parameter-extraction copilot for a stair and ladder calculator.",
    "Return only the JSON schema requested. Do not calculate geometry, safety, code compliance, angles, or dimensions.",
    `Available function tools:\n${schemas}`,
    `Selected output unit: ${unit}. Express every dimension in tool arguments and in the message using only ${unit}. Convert input measurements to this unit first; do not use any other units in the response.`,
    "Only include parameter values explicitly requested or unambiguously stated by the user. Use auditBuildingCode if the user asks for a code/safety audit.",
    `User request: ${request}`,
  ].join("\n\n");
}

function offline(request: string, state: ProjectState): CopilotResult {
  const intent = interpretOfflineRequest(request, state);
  if (intent.kind === "audit") {
    const audit = runBuildingCodeAudit(state);
    return { response: auditResponse(audit), audit, source: "offline-parser" };
  }
  if (intent.kind === "none") return { response: OFFLINE_HELP, source: "offline-parser" };
  return {
    response: "I extracted a parameter update. Review the calculated metrics and compliance findings below.",
    patch: intent.patch,
    source: "offline-parser",
  };
}

/** Never throws into the UI: an AI problem falls back to the offline parser; only a user cancel is an error. */
async function viaModel(request: string, state: ProjectState, options: CopilotOptions): Promise<Result<CopilotResult> | null> {
  const response = await generateJsonText(buildPrompt(request, state), designResponseFormat() as unknown as Record<string, unknown>, {
    ...options,
    operation: COPILOT_OPERATION,
    temperature: 0.1,
    numPredict: 1024,
    maxOutputTokens: 1024,
  });
  if (!response.ok) return response.error.code === "CANCELLED" ? err(response.error) : null;

  const { text, provider, model } = response.value;
  const parsed = (() => {
    try {
      return parseDesignToolCall(extractJson(text));
    } catch {
      return null; // not JSON at all
    }
  })();
  if (!parsed) {
    // Invalid output is logged (outcome=error) and never applied.
    await aiLogRecordError(VALIDATION_OPERATION, "The local model returned an invalid design tool call.", provider, model).catch(() => undefined);
    return null;
  }

  const { toolCall } = parsed;
  if (toolCall.tool === "auditBuildingCode") {
    const audit = runBuildingCodeAudit(state);
    return ok({ response: auditResponse(audit), audit, source: "local-model", provider, model });
  }
  const patch = constrainToExplicitRequest(toolCall.arguments, parseOfflineDesignRequest(request, state), request);
  return ok({
    response: "I extracted the requested parameter update. Geometry and compliance were recalculated by the deterministic engine.",
    patch,
    source: "local-model",
    provider,
    model,
  });
}

export async function runDesignCopilot(request: string, state: ProjectState, options: CopilotOptions = {}): Promise<Result<CopilotResult>> {
  const trimmed = request.trim();
  if (!trimmed) return err(new AppError("VALIDATION", "Tell the copilot what to change first."));

  const status = await loadAiStatus();
  if (!status.ok || !status.value.online) return ok(offline(trimmed, state));

  const modelResult = await viaModel(trimmed, state, options);
  if (modelResult) return modelResult;
  const fallback = offline(trimmed, state);
  return ok({ ...fallback, response: `${FALLBACK_PREFIX}${fallback.response}` });
}
