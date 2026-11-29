import { create } from "zustand";
import type { ProjectKind, ProjectSummary, Revision } from "../domain/projects/project.schema";
import * as service from "../services/projectService";
import { Autosaver } from "../services/autosave";
import type { OpenProject } from "../services/projectService";

type ProjectState = {
  projects: ProjectSummary[];
  current: OpenProject | null;
  /** Increments whenever a project is (re)loaded: open, create, import, or revision restore. */
  loadCount: number;
  revisions: Revision[];
  error: string | null;
  saveError: string | null;
  refresh: () => Promise<void>;
  create: (kind: ProjectKind, name: string) => Promise<boolean>;
  open: (id: string) => Promise<boolean>;
  importScene: () => Promise<boolean>;
  close: () => Promise<void>;
  /** Replaces the working document and schedules an autosave. */
  updateDoc: (doc: OpenProject["doc"]) => void;
  rename: (id: string, name: string) => Promise<void>;
  duplicate: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  loadRevisions: () => Promise<void>;
  saveRevision: (label: string) => Promise<void>;
  restoreRevision: (revisionId: string) => Promise<void>;
};

let saver: Autosaver<OpenProject["doc"]> | null = null;

export const useProjectStore = create<ProjectState>((set, get) => {
  const fail = (message: string) => set({ error: message });

  async function activate(project: OpenProject) {
    saver?.dispose();
    saver = new Autosaver<OpenProject["doc"]>(
      async (doc, token) => service.saveProject(project.summary.id, doc, token),
      project.summary.updatedAt,
      (e) => set({ saveError: e.message }),
      (updatedAt) =>
        set((s) => (s.current ? { current: { ...s.current, summary: { ...s.current.summary, updatedAt } } as OpenProject, saveError: null } : s)),
    );
    set((s) => ({ current: project, loadCount: s.loadCount + 1, revisions: [], error: null, saveError: null }));
    await get().loadRevisions();
  }

  return {
    projects: [],
    current: null,
    loadCount: 0,
    revisions: [],
    error: null,
    saveError: null,

    refresh: async () => {
      const r = await service.listProjects();
      if (r.ok) set({ projects: r.value, error: null });
      else fail(r.error.message);
    },

    create: async (kind, name) => {
      const r = await service.createProject(kind, name);
      if (!r.ok) return fail(r.error.message), false;
      await activate(r.value);
      await get().refresh();
      return true;
    },

    open: async (id) => {
      await get().close();
      const r = await service.openProject(id);
      if (!r.ok) return fail(r.error.message), false;
      await activate(r.value);
      return true;
    },

    importScene: async () => {
      const r = await service.importSceneFile();
      if (!r.ok) return fail(r.error.message), false;
      if (!r.value) return false;
      await activate(r.value);
      await get().refresh();
      return true;
    },

    close: async () => {
      await saver?.flush();
      saver?.dispose();
      saver = null;
      set({ current: null, revisions: [] });
      await get().refresh();
    },

    updateDoc: (doc) => {
      const { current } = get();
      if (!current) return;
      set({ current: { ...current, doc } as OpenProject });
      saver?.schedule(doc);
    },

    rename: async (id, name) => {
      const r = await service.renameProject(id, name);
      if (!r.ok) return fail(r.error.message);
      set((s) => ({
        current: s.current?.summary.id === id ? ({ ...s.current, summary: { ...s.current.summary, name: r.value.name } } as OpenProject) : s.current,
      }));
      await get().refresh();
    },

    duplicate: async (id) => {
      const r = await service.duplicateProject(id);
      if (!r.ok) return fail(r.error.message);
      await get().refresh();
    },

    remove: async (id) => {
      if (get().current?.summary.id === id) {
        saver?.dispose();
        saver = null;
        set({ current: null, revisions: [] });
      }
      const r = await service.deleteProject(id);
      if (!r.ok) fail(r.error.message);
      await get().refresh();
    },

    loadRevisions: async () => {
      const id = get().current?.summary.id;
      if (!id) return;
      const r = await service.listRevisions(id);
      if (r.ok) set({ revisions: r.value });
      else fail(r.error.message);
    },

    saveRevision: async (label) => {
      const id = get().current?.summary.id;
      if (!id) return;
      await saver?.flush();
      const r = await service.createRevision(id, label);
      if (!r.ok) return fail(r.error.message);
      await get().loadRevisions();
      await get().refresh();
    },

    restoreRevision: async (revisionId) => {
      const r = await service.restoreRevision(revisionId);
      if (!r.ok) return fail(r.error.message);
      await activate(r.value);
      await get().refresh();
    },
  };
});
