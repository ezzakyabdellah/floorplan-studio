import { create } from "zustand";

export type Screen = "home" | "floorplan" | "stairs" | "settings";

/** App-level navigation, so any panel (for example an AI error hint) can open another screen. */
export const useUiStore = create<{ screen: Screen; setScreen: (screen: Screen) => void }>((set) => ({
  screen: "home",
  setScreen: (screen) => set({ screen }),
}));
