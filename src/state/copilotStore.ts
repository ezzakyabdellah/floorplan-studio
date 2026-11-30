import { create } from "zustand";
import { describeAiError } from "../domain/assistant/errorMessages";
import { createId } from "../domain/shared/ids";
import { formatDesignPatchSummary, patchChips } from "../domain/stairs/copilotParser";
import type { ProjectState } from "../domain/stairs/types";
import { runDesignCopilot } from "../services/designCopilotService";
import { useStairStore } from "./stairStore";

export type CopilotMessage = {
  id: string;
  request: string;
  status: "working" | "done" | "error" | "cancelled";
  /** What the copilot said (or the error). */
  response: string;
  source?: "local-model" | "offline-parser";
  provider?: string;
  model?: string;
  /** Fields the applied patch set, e.g. `total rise: 108 in`. */
  chips: string[];
  /** The updated dimensions as a sentence. */
  summary?: string;
  auditCounts?: { passed: number; failed: number; warnings: number };
  /** Present while the applied patch can still be undone. */
  undo?: { before: ProjectState; after: ProjectState };
};

type CopilotState = {
  messages: CopilotMessage[];
  busy: boolean;
  submit: (request: string) => Promise<boolean>;
  cancel: () => void;
  /** True when the newest applied patch is still the current design (nothing was edited since). */
  canUndo: () => boolean;
  undoLast: () => boolean;
  clear: () => void;
};

let controller: AbortController | null = null;

export const useCopilotStore = create<CopilotState>((set, get) => {
  const patch = (id: string, change: Partial<CopilotMessage>) => set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, ...change } : m)) }));
  const lastUndoable = () => [...get().messages].reverse().find((m) => m.undo);

  return {
    messages: [],
    busy: false,

    submit: async (request) => {
      const text = request.trim();
      if (!text || get().busy) return false;
      const id = createId();
      const stair = useStairStore.getState();
      set((s) => ({ busy: true, messages: [...s.messages, { id, request: text, status: "working", response: "", chips: [] }] }));
      controller = new AbortController();
      const result = await runDesignCopilot(text, stair.design, { signal: controller.signal });
      controller = null;
      set({ busy: false });

      if (!result.ok) {
        if (result.error.code === "CANCELLED") patch(id, { status: "cancelled", response: "Cancelled." });
        else patch(id, { status: "error", response: describeAiError(result.error).text });
        return false;
      }
      const { response, patch: designPatch, audit, source, provider, model } = result.value;
      const base = { source, provider, model };
      const auditCounts = audit ? { passed: audit.passCount, failed: audit.failCount, warnings: audit.warningCount } : undefined;

      if (!designPatch) {
        patch(id, { ...base, status: "done", response, auditCounts });
        return true;
      }

      // Every patch goes through the stair normalizer; a rejection leaves the design exactly as it was.
      const before = stair.design;
      const applied = useStairStore.getState().updateDesignParameters(designPatch);
      if (!applied.ok) {
        patch(id, { ...base, status: "error", response: `${applied.error.message} The design was not changed.` });
        return false;
      }
      const after = applied.value;
      patch(id, {
        ...base,
        status: "done",
        response,
        chips: patchChips(designPatch, after.units, after.displayUnit),
        summary: formatDesignPatchSummary(designPatch, after.units, after.displayUnit),
        undo: { before, after },
      });
      return true;
    },

    cancel: () => controller?.abort(),

    canUndo: () => {
      const undoable = lastUndoable();
      return Boolean(undoable?.undo && useStairStore.getState().design === undoable.undo.after);
    },

    undoLast: () => {
      const undoable = lastUndoable();
      if (!undoable?.undo || !get().canUndo()) return false;
      useStairStore.getState().restore(undoable.undo.before);
      patch(undoable.id, { undo: undefined, summary: `${undoable.summary ?? "Update"} (undone)` });
      return true;
    },

    clear: () => {
      if (!get().busy) set({ messages: [] });
    },
  };
});
