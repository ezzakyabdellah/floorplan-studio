import { create } from "zustand";
import { DEFAULT_SETTINGS, type SecretsStatus, type SettingKey, type Settings } from "../domain/settings/settings.schema";
import * as service from "../services/settingsService";

type SettingsState = {
  settings: Settings;
  secrets: SecretsStatus | null;
  loaded: boolean;
  error: string | null;
  load: () => Promise<void>;
  set: <K extends SettingKey>(key: K, value: Settings[K]) => Promise<void>;
  saveKey: (key: string) => Promise<boolean>;
  clearKey: () => Promise<void>;
};

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  secrets: null,
  loaded: false,
  error: null,
  load: async () => {
    const [s, k] = await Promise.all([service.loadSettings(), service.loadSecretsStatus()]);
    set({
      settings: s.ok ? s.value : DEFAULT_SETTINGS,
      secrets: k.ok ? k.value : null,
      loaded: true,
      error: !s.ok ? s.error.message : !k.ok ? k.error.message : null,
    });
  },
  /** Optimistic: the value applies immediately and is rolled back if persisting fails. */
  set: async (key, value) => {
    const previous = get().settings;
    set({ settings: { ...previous, [key]: value } });
    const r = await service.updateSetting(key, value);
    set(r.ok ? { settings: r.value, error: null } : { settings: previous, error: r.error.message });
  },
  saveKey: async (key) => {
    const r = await service.saveGeminiKey(key);
    set(r.ok ? { secrets: r.value, error: null } : { error: r.error.message });
    return r.ok;
  },
  clearKey: async () => {
    const r = await service.clearGeminiKey();
    set(r.ok ? { secrets: r.value, error: null } : { error: r.error.message });
  },
}));
