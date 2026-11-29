const LEGACY_KEYS = [
  "floorplan-studio:display-unit",
  "floorplan-studio:show-furniture",
  "floorplan-studio:scene-environment",
  "floorplan-studio:furniture-scale-factor",
  "floorplan-studio:ai-provider",
] as const;

/** Reads the legacy localStorage preferences once, for import into the settings table. */
export function readLegacyPrefs(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (const key of LEGACY_KEYS) {
      const value = localStorage.getItem(key);
      if (value !== null) out[key] = value;
    }
  } catch {
    // storage unavailable
  }
  return out;
}
