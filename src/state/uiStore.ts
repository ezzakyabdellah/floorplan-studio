import { create } from "zustand";

export type Screen = "home" | "floorplan" | "stairs" | "settings";

type UiState = {
  screen: Screen;
  setScreen: (screen: Screen) => void;
  /** Floor-plan editor overlays opened from the top menu. */
  showRevisions: boolean;
  importerOpen: boolean;
  /** Transient status line shown above the editor (export result, import summary, errors). */
  notice: string | null;
  toggleRevisions: () => void;
  setImporterOpen: (open: boolean) => void;
  setNotice: (notice: string | null) => void;
};

/** App-level navigation, so any panel (for example an AI error hint) can open another screen. */
export const useUiStore = create<UiState>((set) => ({
  screen: "home",
  setScreen: (screen) => set({ screen }),
  showRevisions: false,
  importerOpen: false,
  notice: null,
  toggleRevisions: () => set((s) => ({ showRevisions: !s.showRevisions })),
  setImporterOpen: (importerOpen) => set({ importerOpen }),
  setNotice: (notice) => set({ notice }),
}));
