import { create } from "zustand";
import type { ChatMessage } from "../domain/assistant/messages";
import { describeAiError, isCancelled } from "../domain/assistant/errorMessages";
import { offlineAuditText } from "../domain/floorplan/compliance";
import { createId } from "../domain/shared/ids";
import { loadAiStatus } from "../services/ai/aiAdminService";
import { askQuestion, auditWithAi, type AssistantReply } from "../services/planAssistantService";
import { selectCompliance } from "./floorPlanSelectors";
import { useFloorPlanStore } from "./floorPlanStore";
import type { Result } from "../domain/shared/result";

/** How long the user has to answer the timeout prompt before the request is cancelled (matches the AI client). */
export const TIMEOUT_RESPONSE_SECONDS = 10;

export type TimeoutPrompt = { respond: (continueWaiting: boolean) => void; deadline: number };

type AssistantState = {
  messages: ChatMessage[];
  busy: boolean;
  timeoutPrompt: TimeoutPrompt | null;
  ask: (question: string) => Promise<boolean>;
  audit: () => Promise<void>;
  cancel: () => void;
  clear: () => void;
  answerTimeout: (continueWaiting: boolean) => void;
};

let controller: AbortController | null = null;

export const useAssistantStore = create<AssistantState>((set, get) => {
  const patch = (id: string, change: Partial<ChatMessage>) =>
    set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...change } : m)) }));
  const append = (message: ChatMessage) => set((s) => ({ messages: [...s.messages, message] }));

  /** Runs one AI turn into a streaming assistant message and settles it from the result. */
  async function turn(kind: "question" | "audit", call: (opts: Parameters<typeof askQuestion>[2]) => Promise<Result<AssistantReply>>) {
    const id = createId();
    controller = new AbortController();
    append({ id, role: "assistant", text: "", status: "streaming", kind });
    set({ busy: true, timeoutPrompt: null });

    const result = await call({
      signal: controller.signal,
      onChunk: (chunk) => set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, text: m.text + chunk } : m)) })),
      onTimeout: (respond) =>
        set({
          timeoutPrompt: {
            deadline: Date.now() + TIMEOUT_RESPONSE_SECONDS * 1000,
            respond: (keepWaiting) => {
              set({ timeoutPrompt: null });
              respond(keepWaiting);
            },
          },
        }),
    });
    controller = null;
    set({ busy: false, timeoutPrompt: null });

    if (result.ok) {
      patch(id, { text: result.value.text, status: "done", provider: result.value.provider, model: result.value.model });
    } else if (isCancelled(result.error)) {
      // Keep whatever streamed in, and mark it as stopped.
      const partial = get().messages.find((m) => m.id === id)?.text ?? "";
      patch(id, { status: "cancelled", text: partial || "Cancelled." });
    } else {
      const { text, hint } = describeAiError(result.error);
      patch(id, { status: "error", kind: "error", text, hint });
    }
    return result.ok;
  }

  return {
    messages: [],
    busy: false,
    timeoutPrompt: null,

    ask: async (question) => {
      const trimmed = question.trim();
      if (!trimmed || get().busy) return false;
      append({ id: createId(), role: "user", text: trimmed, status: "done" });
      const doc = useFloorPlanStore.getState().doc;
      return turn("question", (opts) => askQuestion(trimmed, doc, opts));
    },

    audit: async () => {
      if (get().busy) return;
      const doc = useFloorPlanStore.getState().doc;
      append({ id: createId(), role: "user", text: "Run an AI compliance audit.", status: "done" });

      // With no reachable provider, the deterministic rule engine answers instead.
      const status = await loadAiStatus();
      if (!status.ok || !status.value.online) {
        append({ id: createId(), role: "assistant", text: offlineAuditText(selectCompliance(doc)), status: "done", kind: "offline-audit", provider: "local rules" });
        return;
      }
      await turn("audit", (opts) => auditWithAi(doc, opts));
    },

    cancel: () => {
      // Abort directly: answering "stop" to the timeout prompt would report a timeout, not the user's cancel.
      set({ timeoutPrompt: null });
      controller?.abort();
    },

    clear: () => {
      if (get().busy) return;
      set({ messages: [] });
    },

    answerTimeout: (continueWaiting) => get().timeoutPrompt?.respond(continueWaiting),
  };
});
