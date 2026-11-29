import { LEGACY_STAIR_LIBRARY_KEY } from "../../domain/projects/project.schema";

/** Raw legacy stair library, or null when absent or unreadable. */
export function readLegacyStairLibrary(): unknown {
  try {
    const text = localStorage.getItem(LEGACY_STAIR_LIBRARY_KEY);
    return text ? (JSON.parse(text) as unknown) : null;
  } catch {
    return null;
  }
}
