import { LEGACY_INSPECTIONS_KEY } from "../../domain/inspections/inspection.schema";

/** Raw legacy inspection history (a JSON array), or null when absent or unreadable. */
export function readLegacyInspections(): unknown {
  try {
    const text = localStorage.getItem(LEGACY_INSPECTIONS_KEY);
    return text ? (JSON.parse(text) as unknown) : null;
  } catch {
    return null;
  }
}
