import { create } from "zustand";
import type { AiLogEntry, AiStatus } from "../domain/ai/ai.schema";
import * as service from "../services/ai/aiAdminService";

type AiState = {
  status: AiStatus | null;
  checking: boolean;
  log: AiLogEntry[];
  error: string | null;
  refreshStatus: () => Promise<void>;
  refreshLog: () => Promise<void>;
  exportLog: () => Promise<string | null>;
};

export const useAiStore = create<AiState>((set) => ({
  status: null,
  checking: false,
  log: [],
  error: null,
  refreshStatus: async () => {
    set({ checking: true });
    const r = await service.loadAiStatus();
    set(r.ok ? { status: r.value, checking: false, error: null } : { checking: false, error: r.error.message });
  },
  refreshLog: async () => {
    const r = await service.listAiLog(100);
    set(r.ok ? { log: r.value, error: null } : { error: r.error.message });
  },
  exportLog: async () => {
    const r = await service.exportAiLog();
    if (!r.ok) {
      set({ error: r.error.message });
      return null;
    }
    return r.value;
  },
}));
