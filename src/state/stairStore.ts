import { create } from "zustand";
import { AppError } from "../domain/shared/errors";
import { err, ok, type Result } from "../domain/shared/result";
import { runBuildingCodeAudit } from "../domain/stairs/audit";
import { applyParametersPatch, createDefaultProjectState, loadProjectState, toStairDoc } from "../domain/stairs/normalize";
import type { AuditReport, EngineeringUnits, LengthUnit, ProjectParametersPatch, ProjectState } from "../domain/stairs/types";
import { useProjectStore } from "./projectStore";

type StairState = {
  projectId: string | null;
  /** Inputs plus metrics derived from them on every change and load. */
  design: ProjectState;
  /** Increments on load/reset so views can refit or reset local state. */
  revision: number;
  load: (projectId: string | null, doc: unknown) => Result<ProjectState>;
  updateDesignParameters: (patch: ProjectParametersPatch) => Result<ProjectState>;
  setUnits: (units: EngineeringUnits) => Result<ProjectState>;
  setDisplayUnit: (displayUnit: LengthUnit) => Result<ProjectState>;
  /** Puts back an earlier design (for example undoing an applied copilot patch). */
  restore: (design: ProjectState) => void;
  /** Deterministic code audit of the current design. */
  auditBuildingCode: () => AuditReport;
  reset: () => void;
};

const toError = (error: unknown, fallback: string) =>
  new AppError("VALIDATION", error instanceof Error && error.message ? error.message : fallback);

export const useStairStore = create<StairState>((set, get) => {
  /** Commits a new design and schedules an autosave of the document (never the derived metrics). */
  function commit(next: ProjectState, extra: Partial<StairState> = {}) {
    set({ design: next, ...extra });
    if (get().projectId) useProjectStore.getState().updateDoc(toStairDoc(next));
  }

  return {
    projectId: null,
    design: createDefaultProjectState(),
    revision: 0,

    /** Invalid documents are rejected and leave the current design untouched. */
    load: (projectId, doc) => {
      try {
        const design = loadProjectState(doc);
        set((s) => ({ projectId, design, revision: s.revision + 1 }));
        return ok(design);
      } catch (error) {
        return err(toError(error, "Could not load project."));
      }
    },

    updateDesignParameters: (patch) => {
      try {
        const next = applyParametersPatch(get().design, patch);
        commit(next);
        return ok(next);
      } catch (error) {
        return err(toError(error, "Invalid project update."));
      }
    },

    setUnits: (units) => get().updateDesignParameters({ units }),
    setDisplayUnit: (displayUnit) => get().updateDesignParameters({ displayUnit }),

    restore: (design) => commit(design),

    auditBuildingCode: () => runBuildingCodeAudit(get().design),

    reset: () => commit(createDefaultProjectState(), { revision: get().revision + 1 }),
  };
});
