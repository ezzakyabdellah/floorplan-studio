import { err, ok, type Result } from "../domain/shared/result";
import { ADVISOR_SYSTEM, buildAdvisorPrompt, EMPTY_SUGGESTION, layoutSuggestionSchema, type LayoutSuggestion } from "../domain/room/advisor";
import type { RoomState } from "../domain/room/roomState";
import { loadAiStatus } from "./ai/aiAdminService";
import { generateJson, type GenerateOptions } from "./ai/aiClient";

export type AdvisorResult = { suggestion: LayoutSuggestion; model?: string; note: string };
export type AdvisorOptions = Pick<GenerateOptions, "signal" | "model" | "timeoutMs"> & { goal?: string };

/** Asks the AI to imagine a better arrangement. Offline or failed AI yields an empty suggestion with a note; only cancel is an error. */
export async function suggestRoomLayout(state: RoomState, options: AdvisorOptions = {}): Promise<Result<AdvisorResult>> {
  const status = await loadAiStatus();
  if (!status.ok || !status.value.online || status.value.models.length === 0) {
    return ok({ suggestion: EMPTY_SUGGESTION, note: "The AI provider is not available, so no suggestions were generated." });
  }
  const res = await generateJson(buildAdvisorPrompt(state, options.goal), layoutSuggestionSchema, {}, {
    operation: "room-layout-advice",
    systemInstruction: ADVISOR_SYSTEM,
    signal: options.signal,
    model: options.model?.trim() || undefined,
    timeoutMs: options.timeoutMs,
  });
  if (!res.ok) {
    if (res.error.code === "CANCELLED") return err(res.error);
    return ok({ suggestion: EMPTY_SUGGESTION, note: `The AI could not produce a usable suggestion (${res.error.message}).` });
  }
  const { value, result } = res.value;
  return ok({ suggestion: value, model: result.model, note: `${result.model} proposed ${value.moves.length} moves; each is checked against the room before applying.` });
}
