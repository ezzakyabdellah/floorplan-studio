import { create } from "zustand";
import { createId } from "../domain/shared/ids";
import { createDefaultScene } from "../domain/floorplan/defaultScene";
import { normalizeFurnitureScaleFactor, scaleFurnitureByFactor } from "../domain/floorplan/furnitureScale";
import * as ops from "../domain/floorplan/sceneOps";
import * as areaOps from "../domain/floorplan/areas";
import { findLockViolations, lockStructure, type LockViolation, type SceneLock } from "../domain/floorplan/sceneDiff";
import { isFloorPlanUnit } from "../domain/floorplan/units";
import type {
  ActiveTool,
  ActiveView,
  FloorPlanDoc,
  FloorPlanUnit,
  Furniture,
  FurnitureKind,
  Opening,
  OpeningType,
  Vec2,
  SceneEnvironment,
  Wall,
} from "../domain/floorplan/types";
import { useProjectStore } from "./projectStore";
import { useSettingsStore } from "./settingsStore";

export type Selection = { kind: "wall" | "opening" | "furniture" | "area"; id: string } | null;
export type Panel = "compliance" | "ai" | null;

const HISTORY_LIMIT = 100;

type FloorPlanState = {
  projectId: string | null;
  doc: FloorPlanDoc;
  /** Drives the camera refit; increments on load, import, and reset. */
  revision: number;
  activeTool: ActiveTool;
  activeView: ActiveView;
  selection: Selection;
  panel: Panel;
  isFurnitureDragging: boolean;
  past: FloorPlanDoc[];
  future: FloorPlanDoc[];

  load: (projectId: string, doc: FloorPlanDoc) => void;
  setActiveTool: (tool: ActiveTool) => void;
  setActiveView: (view: ActiveView) => void;
  setPanel: (panel: Panel) => void;
  togglePanel: (panel: Exclude<Panel, null>) => void;
  setFurnitureDragging: (dragging: boolean) => void;
  select: (selection: Selection) => void;
  clearSelection: () => void;

  /** Records the current doc for undo. Call once at the start of a drag, then update with `record: false`. */
  checkpoint: () => void;
  undo: () => void;
  redo: () => void;

  addWall: (x1: number, y1: number, x2: number, y2: number, overrides?: { thickness?: number; height?: number }) => string;
  updateWall: (id: string, patch: Partial<Omit<Wall, "id">>, record?: boolean) => void;
  deleteWall: (id: string) => void;
  addOpening: (wallId: string, type: OpeningType, positionOnWall: number, width?: number) => string | null;
  updateOpening: (id: string, patch: Partial<Omit<Opening, "id">>) => void;
  deleteOpening: (id: string) => void;
  addFurniture: (kind: FurnitureKind, x: number, y: number) => string;
  updateFurniture: (id: string, patch: Partial<Omit<Furniture, "id">>, record?: boolean) => void;
  deleteFurniture: (id: string) => void;
  setFurniture: (furniture: Furniture[]) => void;
  /** Names the room containing `point` (blank clears the name). Returns false when the point is not inside a room. */
  nameRoomAt: (point: Vec2, name: string) => boolean;
  /** Adds a named zone between two corners; returns its id, or null if the name is blank or the zone too small. */
  addZone: (a: Vec2, b: Vec2, name: string) => string | null;
  renameArea: (id: string, name: string) => void;
  deleteArea: (id: string) => void;
  /** Moves/rotates existing furniture in one undo step (rotation in radians). */
  applyFurniturePoses: (poses: Array<{ id: string; x: number; y: number; rotation: number }>) => void;
  /** Replaces the whole document (undoable), e.g. after importing plan text. */
  replaceDoc: (doc: FloorPlanDoc) => void;
  /**
   * Applies `produce(doc)` only if no element in `lock` is removed or changed. Returns the violations
   * (empty when the edit was applied), so callers can tell the user why an AI edit was rejected.
   */
  applyGuarded: (produce: (doc: FloorPlanDoc) => FloorPlanDoc, lock: (doc: FloorPlanDoc) => SceneLock) => LockViolation[];
  /** Delete order: opening, then wall, then furniture. Returns whether something was removed. */
  deleteSelection: () => boolean;
  importPlan: (
    walls: Wall[],
    openings: Opening[],
    options?: ops.ImportOptions,
  ) => { wallCount: number; openingCount: number };
  resetScene: () => void;

  // View preferences (persisted through settings; view-only).
  setUnit: (unit: FloorPlanUnit) => void;
  setShowFurniture: (show: boolean) => void;
  toggleFurnitureVisibility: () => void;
  setEnvironment: (environment: SceneEnvironment) => void;
  setFurnitureScaleFactor: (factor: number) => void;
};

const prefs = () => useSettingsStore.getState();
const scaleFactor = () => normalizeFurnitureScaleFactor(prefs().settings["floorplan.furnitureScaleFactor"]);

const emptySelection = { selection: null as Selection, isFurnitureDragging: false };

export const useFloorPlanStore = create<FloorPlanState>((set, get) => {
  /** Applies a new doc, records undo history, clears redo, and schedules an autosave. */
  function commit(next: FloorPlanDoc, extra: Partial<FloorPlanState> = {}, record = true) {
    const { doc, past, projectId } = get();
    set({
      doc: next,
      past: record ? [...past, doc].slice(-HISTORY_LIMIT) : past,
      future: record ? [] : get().future,
      ...extra,
    });
    if (projectId) useProjectStore.getState().updateDoc(next);
  }

  return {
    projectId: null,
    doc: createDefaultScene(),
    revision: 0,
    activeTool: "select",
    activeView: "2d",
    selection: null,
    panel: "compliance",
    isFurnitureDragging: false,
    past: [],
    future: [],

    /** Loading rescales furniture by `currentFactor / fileFactor` so sizes follow the user's preference. */
    load: (projectId, doc) => {
      const current = scaleFactor();
      const fileFactor = normalizeFurnitureScaleFactor(doc.furnitureScaleFactor ?? 1);
      const loaded: FloorPlanDoc = {
        ...doc,
        furniture: scaleFurnitureByFactor(doc.furniture ?? [], current / fileFactor),
        furnitureScaleFactor: current,
      };
      set((s) => ({ projectId, doc: loaded, past: [], future: [], ...emptySelection, revision: s.revision + 1 }));
    },

    setActiveTool: (activeTool) => set({ activeTool }),
    setActiveView: (activeView) => set({ activeView }),
    setPanel: (panel) => set({ panel }),
    togglePanel: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
    setFurnitureDragging: (isFurnitureDragging) => set({ isFurnitureDragging }),
    select: (selection) => set({ selection, isFurnitureDragging: false }),
    clearSelection: () => set({ ...emptySelection }),

    checkpoint: () => set((s) => ({ past: [...s.past, s.doc].slice(-HISTORY_LIMIT), future: [] })),

    undo: () => {
      const { past, doc, future } = get();
      const previous = past.at(-1);
      if (!previous) return;
      set({ doc: previous, past: past.slice(0, -1), future: [doc, ...future], ...emptySelection });
      if (get().projectId) useProjectStore.getState().updateDoc(previous);
    },

    redo: () => {
      const { past, doc, future } = get();
      const next = future[0];
      if (!next) return;
      set({ doc: next, past: [...past, doc], future: future.slice(1), ...emptySelection });
      if (get().projectId) useProjectStore.getState().updateDoc(next);
    },

    addWall: (x1, y1, x2, y2, overrides) => {
      const r = ops.addWall(get().doc, { x1, y1, x2, y2, ...overrides }, createId);
      commit(r.doc, { selection: { kind: "wall", id: r.id }, isFurnitureDragging: false });
      return r.id;
    },

    updateWall: (id, patch, record = true) => commit(ops.updateWall(get().doc, id, patch), {}, record),

    deleteWall: (id) => {
      const { selection, doc } = get();
      const cascaded = new Set(doc.openings.filter((o) => o.wallId === id).map((o) => o.id));
      const clear =
        selection && ((selection.kind === "wall" && selection.id === id) || (selection.kind === "opening" && cascaded.has(selection.id)));
      commit(ops.deleteWall(doc, id), clear ? { selection: null } : {});
    },

    addOpening: (wallId, type, positionOnWall, width) => {
      const r = ops.addOpening(get().doc, { wallId, type, positionOnWall, width }, createId);
      if (!r) return null;
      commit(r.doc, { selection: { kind: "opening", id: r.id }, isFurnitureDragging: false });
      return r.id;
    },

    updateOpening: (id, patch) => commit(ops.updateOpening(get().doc, id, patch)),

    deleteOpening: (id) => {
      const sel = get().selection;
      commit(ops.deleteOpening(get().doc, id), sel?.kind === "opening" && sel.id === id ? { selection: null } : {});
    },

    addFurniture: (kind, x, y) => {
      const r = ops.addFurniture(get().doc, { kind, x, y, scaleFactor: scaleFactor() }, createId);
      commit(r.doc, { selection: { kind: "furniture", id: r.id } });
      return r.id;
    },

    updateFurniture: (id, patch, record = true) => commit(ops.updateFurniture(get().doc, id, patch), {}, record),

    deleteFurniture: (id) => {
      const sel = get().selection;
      commit(ops.deleteFurniture(get().doc, id), sel?.kind === "furniture" && sel.id === id ? { selection: null } : {});
    },

    /** Bulk replacement (AI furnishing); sizes follow the user's scale factor. */
    setFurniture: (furniture) => {
      const sel = get().selection;
      const keep = sel?.kind === "furniture" && furniture.some((f) => f.id === sel.id);
      const before = get().doc;
      const next = { ...before, furniture: scaleFurnitureByFactor(furniture, scaleFactor()) };
      // AI furnishing must never alter the structure; refuse the edit if it somehow would.
      if (findLockViolations(before, next, lockStructure(before)).length > 0) return;
      commit(next, sel?.kind === "furniture" && !keep ? { selection: null } : {});
    },

    nameRoomAt: (point, name) => {
      const before = get().doc;
      const next = areaOps.setRoomName(before, point, name, createId);
      if (next === before) return false;
      commit(next);
      return true;
    },

    addZone: (a, b, name) => {
      const r = areaOps.addZone(get().doc, a, b, name, createId);
      if (!r.id) return null;
      commit(r.doc, { selection: { kind: "area", id: r.id } });
      return r.id;
    },

    renameArea: (id, name) => {
      const before = get().doc;
      const next = areaOps.renameArea(before, id, name);
      if (next !== before) commit(next);
    },

    deleteArea: (id) => {
      const sel = get().selection;
      commit(areaOps.deleteArea(get().doc, id), sel?.kind === "area" && sel.id === id ? { selection: null } : {});
    },

    applyFurniturePoses: (poses) => {
      if (poses.length === 0) return;
      const doc = poses.reduce((d, p) => ops.updateFurniture(d, p.id, { x: p.x, y: p.y, rotation: p.rotation }), get().doc);
      commit(doc);
    },

    replaceDoc: (doc) => {
      commit({ ...doc, furnitureScaleFactor: scaleFactor() }, { ...emptySelection, activeTool: "select", revision: get().revision + 1 });
    },

    applyGuarded: (produce, lock) => {
      const before = get().doc;
      const after = produce(before);
      const violations = findLockViolations(before, after, lock(before));
      if (violations.length === 0) commit(after, { ...emptySelection });
      return violations;
    },

    deleteSelection: () => {
      const { selection } = get();
      if (!selection) return false;
      if (selection.kind === "opening") get().deleteOpening(selection.id);
      else if (selection.kind === "wall") get().deleteWall(selection.id);
      else if (selection.kind === "area") get().deleteArea(selection.id);
      else get().deleteFurniture(selection.id);
      return true;
    },

    importPlan: (walls, openings, options) => {
      const r = ops.importPlan(get().doc, { walls, openings }, options ?? {}, createId);
      commit(r.doc, { ...emptySelection, activeView: "3d", activeTool: "select", revision: get().revision + 1 });
      return { wallCount: r.wallCount, openingCount: r.openingCount };
    },

    resetScene: () => {
      const scene = createDefaultScene();
      commit({ ...scene, furnitureScaleFactor: scaleFactor() }, { ...emptySelection, activeTool: "select", revision: get().revision + 1 });
    },

    setUnit: (unit) => {
      if (isFloorPlanUnit(unit)) void prefs().set("floorplan.displayUnit", unit);
    },

    setShowFurniture: (show) => {
      void prefs().set("floorplan.showFurniture", show);
      if (!show) {
        const sel = get().selection;
        set({ isFurnitureDragging: false, ...(sel?.kind === "furniture" ? { selection: null } : {}) });
      }
    },

    toggleFurnitureVisibility: () => get().setShowFurniture(!prefs().settings["floorplan.showFurniture"]),

    setEnvironment: (environment) => void prefs().set("floorplan.environment", environment),

    setFurnitureScaleFactor: (factor) => {
      const next = normalizeFurnitureScaleFactor(factor);
      const previous = scaleFactor();
      if (next === previous) return;
      void prefs().set("floorplan.furnitureScaleFactor", next);
      const { doc } = get();
      commit({ ...doc, furniture: scaleFurnitureByFactor(doc.furniture ?? [], next / previous), furnitureScaleFactor: next }, {}, false);
    },
  };
});
