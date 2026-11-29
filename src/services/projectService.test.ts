import { beforeEach, describe, expect, it } from "vitest";
import { resetFakes } from "../infra/ipc/fake";
import {
  createProject,
  createRevision,
  deleteProject,
  duplicateProject,
  listProjects,
  listRevisions,
  openProject,
  renameProject,
  restoreRevision,
  saveProject,
} from "./projectService";

beforeEach(() => resetFakes());

async function mustCreate(kind: "floorplan" | "stair", name = "") {
  const r = await createProject(kind, name);
  if (!r.ok) throw r.error;
  return r.value;
}

describe("projectService", () => {
  it("creates both kinds with default names", async () => {
    const fp = await mustCreate("floorplan");
    const st = await mustCreate("stair");
    expect(fp.summary.name).toBe("Untitled Floor Plan");
    expect(st.summary.name).toBe("Untitled project");
    expect(fp.kind === "floorplan" && fp.doc.walls).toHaveLength(4); // default 20x15 room
    expect(fp.kind === "floorplan" && fp.doc.openings).toHaveLength(1);
    const list = await listProjects();
    expect(list.ok && list.value).toHaveLength(2);
  });

  it("round-trips a saved floor plan and detects stale saves", async () => {
    const p = await mustCreate("floorplan", "Home");
    const doc = { ...p.doc, walls: [{ id: "w", x1: 0, y1: 0, x2: 10, y2: 0, thickness: 0.5, height: 8 }] };
    const saved = await saveProject(p.summary.id, doc, p.summary.updatedAt);
    expect(saved.ok).toBe(true);
    const stale = await saveProject(p.summary.id, doc, p.summary.updatedAt);
    expect(!stale.ok && stale.error.code).toBe("CONFLICT");
    const reopened = await openProject(p.summary.id);
    expect(reopened.ok && reopened.value.kind === "floorplan" && reopened.value.doc.walls).toHaveLength(1);
  });

  it("strips derived metrics when reopening a stair doc and rejects bad docs", async () => {
    const p = await mustCreate("stair");
    const withMetrics = { ...p.doc, calculatedMetrics: { stale: true } };
    await saveProject(p.summary.id, withMetrics, p.summary.updatedAt);
    const r = await openProject(p.summary.id);
    expect(r.ok && "calculatedMetrics" in r.value.doc).toBe(false);

    const next = await openProject(p.summary.id);
    if (!next.ok) throw next.error;
    await saveProject(p.summary.id, { nonsense: true }, next.value.summary.updatedAt);
    const bad = await openProject(p.summary.id);
    expect(!bad.ok && bad.error.message).toBe("Saved project has an unsupported format.");
  });

  it("renames, duplicates, snapshots, restores and deletes", async () => {
    const p = await mustCreate("stair", "Entry");
    const id = p.summary.id;
    const renamed = await renameProject(id, "  Porch ");
    expect(renamed.ok && renamed.value.name).toBe("Porch");

    const rev = await createRevision(id, "");
    expect(rev.ok && rev.value.label).toBe("Revision 1");

    const copy = await duplicateProject(id);
    if (!copy.ok) throw copy.error;
    expect(copy.value.summary.name).toBe("Porch copy");
    const copyRevs = await listRevisions(copy.value.summary.id);
    expect(copyRevs.ok && copyRevs.value).toHaveLength(1);

    if (!rev.ok) throw rev.error;
    const restored = await restoreRevision(rev.value.id);
    expect(restored.ok).toBe(true);

    expect((await deleteProject(id)).ok).toBe(true);
    const gone = await openProject(id);
    expect(!gone.ok && gone.error.code).toBe("NOT_FOUND");
  });
});
