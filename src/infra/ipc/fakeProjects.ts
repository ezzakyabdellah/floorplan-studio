import { AppError } from "../../domain/shared/errors";
import { cascadeFakeInspections } from "./fakeInspections";

type Args = Record<string, unknown> | undefined;
type Rec = { id: string; kind: string; name: string; doc: unknown; createdAt: string; updatedAt: string };
type Rev = { id: string; projectId: string; label: string; savedAt: string; doc: unknown };

let projects = new Map<string, Rec>();
let revisions: Rev[] = [];
let clock = 0;
let ids = 0;

const tick = () => `2024-01-01T00:00:${String(++clock).padStart(6, "0")}Z`;
const nextId = () => `fake-${++ids}`;
const clone = <T>(v: T): T => structuredClone(v);

export const fakeProjectExists = (id: string): boolean => projects.has(id);

export function resetFakeProjects(): void {
  projects = new Map();
  revisions = [];
  clock = 0;
  ids = 0;
}

const summary = (p: Rec) => ({
  id: p.id,
  kind: p.kind,
  name: p.name,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
  revisionCount: revisions.filter((r) => r.projectId === p.id).length,
});
const full = (p: Rec) => ({ ...summary(p), doc: clone(p.doc) });
const need = (id: unknown): Rec => {
  const p = projects.get(String(id));
  if (!p) throw new AppError("NOT_FOUND", "Project was not found.");
  return p;
};
const nameOf = (name: unknown, kind: string) =>
  String(name ?? "").trim() || (kind === "floorplan" ? "Untitled Floor Plan" : "Untitled project");

export const projectHandlers: Record<string, (args: Args) => unknown> = {
  projects_list: (a) =>
    [...projects.values()]
      .filter((p) => !a?.kind || p.kind === a.kind)
      .sort((x, y) => y.updatedAt.localeCompare(x.updatedAt))
      .map(summary),
  project_get: (a) => full(need(a?.id)),
  project_create: (a) => {
    const i = a?.input as { kind: string; name: string; doc: unknown };
    const now = tick();
    const p: Rec = { id: nextId(), kind: i.kind, name: nameOf(i.name, i.kind), doc: clone(i.doc), createdAt: now, updatedAt: now };
    projects.set(p.id, p);
    return full(p);
  },
  project_save: (a) => {
    const i = a?.input as { id: string; doc: unknown; expectedUpdatedAt: string };
    const p = need(i.id);
    if (p.updatedAt !== i.expectedUpdatedAt) {
      throw new AppError("CONFLICT", "This project was changed elsewhere. Reload it before saving again.");
    }
    p.doc = clone(i.doc);
    p.updatedAt = tick();
    return summary(p);
  },
  project_rename: (a) => {
    const p = need(a?.id);
    p.name = nameOf(a?.name, p.kind);
    return summary(p);
  },
  project_duplicate: (a) => {
    const src = need(a?.id);
    const now = tick();
    const copy: Rec = {
      ...src,
      id: nextId(),
      name: String(a?.name ?? "").trim() || `${src.name} copy`,
      doc: clone(src.doc),
      createdAt: now,
      updatedAt: now,
    };
    projects.set(copy.id, copy);
    for (const r of revisions.filter((r) => r.projectId === src.id)) {
      revisions.push({ ...r, id: nextId(), projectId: copy.id, doc: clone(r.doc) });
    }
    return full(copy);
  },
  project_delete: (a) => {
    need(a?.id);
    projects.delete(String(a?.id));
    cascadeFakeInspections(String(a?.id));
    revisions = revisions.filter((r) => r.projectId !== a?.id);
    return null;
  },
  revisions_list: (a) => {
    need(a?.projectId);
    return revisions.filter((r) => r.projectId === a?.projectId).map(clone);
  },
  revision_create: (a) => {
    const p = need(a?.projectId);
    const n = revisions.filter((r) => r.projectId === p.id).length + 1;
    const rev: Rev = {
      id: nextId(),
      projectId: p.id,
      label: String(a?.label ?? "").trim() || `Revision ${n}`,
      savedAt: tick(),
      doc: clone(p.doc),
    };
    revisions.push(rev);
    return clone(rev);
  },
  revision_restore: (a) => {
    const rev = revisions.find((r) => r.id === a?.revisionId);
    if (!rev) throw new AppError("NOT_FOUND", "Revision was not found.");
    const p = need(rev.projectId);
    p.doc = clone(rev.doc);
    p.updatedAt = tick();
    return full(p);
  },
  legacy_import_stair_library: () => ({ imported: 0, skipped: 0 }),
};
