import { create } from "zustand";
import { applySuggestion, type AppliedSuggestion, type LayoutSuggestion } from "../domain/room/advisor";
import { roomStateFromScene, type RoomState } from "../domain/room/roomState";
import { inferFurnitureRooms } from "../domain/furniture/roomInference";
import { suggestRoomLayout } from "../services/roomAdvisorService";
import { dryRunRoom, loadBackendAvailability, runRoomWalkthrough, type BackendAvailability } from "../services/roomDesignService";
import type { ImageBackendId } from "../services/hfImageProvider";
import type { DryRunReport, WalkthroughFrame } from "../services/walkthroughService";
import { useFloorPlanStore } from "./floorPlanStore";

export type RoomDesignBusy = "idle" | "suggesting" | "checking" | "generating";

type RoomDesignState = {
  roomId: number | null;
  goal: string;
  style: string;
  backend: ImageBackendId;
  maxSpend: string;
  availability: BackendAvailability | null;
  suggestion: LayoutSuggestion | null;
  suggestionNote: string | null;
  preview: AppliedSuggestion | null;
  report: DryRunReport | null;
  frames: WalkthroughFrame[];
  spentUsd: number;
  runNote: string | null;
  busy: RoomDesignBusy;
  error: string | null;

  patch: (p: Partial<Pick<RoomDesignState, "roomId" | "goal" | "style" | "backend" | "maxSpend">>) => void;
  refreshAvailability: () => Promise<void>;
  suggest: () => Promise<void>;
  previewSuggestion: () => void;
  applyPreview: () => void;
  discardPreview: () => void;
  dryRun: () => Promise<void>;
  run: () => Promise<void>;
  cancel: () => void;
};

let controller: AbortController | null = null;

/** The selected room's state from the current document (first room when none is selected), or null. */
export function currentRoomState(roomId: number | null): RoomState | null {
  const { doc } = useFloorPlanStore.getState();
  try {
    const { rooms } = inferFurnitureRooms(doc.walls, doc.openings);
    const room = rooms.find((r) => r.id === roomId) ?? rooms.find((r) => r.kind !== "circulation") ?? rooms[0];
    return room ? roomStateFromScene(doc, room.id, rooms) : null;
  } catch {
    return null;
  }
}

export function parseMaxSpend(text: string): number | undefined {
  const v = Number(text);
  return text.trim() !== "" && Number.isFinite(v) && v >= 0 ? v : undefined;
}

export const useRoomDesignStore = create<RoomDesignState>((set, get) => {
  const clearResults = () => set({ suggestion: null, suggestionNote: null, preview: null, report: null, frames: [], spentUsd: 0, runNote: null, error: null });

  return {
    roomId: null,
    goal: "",
    style: "modern, natural light, neutral palette",
    backend: "huggingface",
    maxSpend: "0.25",
    availability: null,
    suggestion: null,
    suggestionNote: null,
    preview: null,
    report: null,
    frames: [],
    spentUsd: 0,
    runNote: null,
    busy: "idle",
    error: null,

    patch: (p) => {
      if ("roomId" in p && p.roomId !== get().roomId) clearResults();
      set(p);
    },

    refreshAvailability: async () => set({ availability: await loadBackendAvailability() }),

    suggest: async () => {
      const state = currentRoomState(get().roomId);
      if (!state || get().busy !== "idle") return;
      controller = new AbortController();
      set({ busy: "suggesting", error: null, preview: null });
      const r = await suggestRoomLayout(state, { goal: get().goal, signal: controller.signal });
      controller = null;
      if (!r.ok) {
        set({ busy: "idle", error: r.error.code === "CANCELLED" ? "Cancelled." : r.error.message });
        return;
      }
      set({ busy: "idle", suggestion: r.value.suggestion, suggestionNote: r.value.note });
      get().previewSuggestion();
    },

    previewSuggestion: () => {
      const { suggestion, roomId } = get();
      const state = currentRoomState(roomId);
      if (!suggestion || !state) return;
      set({ preview: applySuggestion(state, suggestion) });
    },

    applyPreview: () => {
      const { preview } = get();
      if (!preview || preview.applied.length === 0) return;
      const ids = new Set(preview.applied.map((m) => m.id));
      const poses = preview.state.items
        .filter((i) => ids.has(i.id))
        .map((i) => ({ id: i.id, x: i.x, y: i.y, rotation: (i.rotationDeg * Math.PI) / 180 }));
      useFloorPlanStore.getState().applyFurniturePoses(poses);
      set({ preview: null, suggestion: null, suggestionNote: `Applied ${poses.length} move${poses.length === 1 ? "" : "s"}. Undo restores the previous layout.`, report: null, frames: [] });
    },

    discardPreview: () => set({ preview: null }),

    dryRun: async () => {
      const state = currentRoomState(get().roomId);
      if (!state || get().busy !== "idle") return;
      set({ busy: "checking", error: null });
      const { backend, style, maxSpend } = get();
      const report = await dryRunRoom(state, { backend, style, maxSpendUsd: parseMaxSpend(maxSpend) });
      set({ busy: "idle", report });
    },

    run: async () => {
      const state = currentRoomState(get().roomId);
      if (!state || get().busy !== "idle") return;
      controller = new AbortController();
      set({ busy: "generating", error: null, frames: [], spentUsd: 0, runNote: null });
      const { backend, style, maxSpend } = get();
      const r = await runRoomWalkthrough(state, {
        backend,
        style,
        maxSpendUsd: parseMaxSpend(maxSpend),
        signal: controller.signal,
        onFrame: (f) => set((s) => ({ frames: [...s.frames, f], runNote: null })),
        onStatus: (message) => set({ runNote: message }),
      });
      controller = null;
      if (!r.ok) {
        set({ busy: "idle", error: r.error.code === "CANCELLED" ? "Cancelled. Finished views are cached and will be reused." : r.error.message });
        return;
      }
      const { spentUsd, stoppedForBudget, failed, frames } = r.value;
      const note = failed
        ? `Stopped at "${failed.stop}": ${failed.error.message} Finished views are cached; run again to resume.`
        : stoppedForBudget
          ? `Stopped at the spend limit after ${frames.length} of 4 views. Raise max spend and run again to resume.`
          : `Done: ${frames.length} views.`;
      set({ busy: "idle", frames, spentUsd, runNote: note });
    },

    cancel: () => controller?.abort(),
  };
});
