import type { ProjectState } from "../../stairs/types";

/** Native units per foot: project units are inches (imperial) or millimetres (metric). */
export function nativePerFoot(project: Pick<ProjectState, "units">) {
  return project.units === "imperial" ? 12 : 304.8;
}
