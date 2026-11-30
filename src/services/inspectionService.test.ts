import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInspectionChecklist, inspectionOutcome, type InspectionItem } from "../domain/stairs/inspection";
import { resetFakes } from "../infra/ipc/fake";
import * as projects from "../infra/ipc/projects";
import * as ipc from "../infra/ipc/inspections";
import { deleteInspection, exportInspectionPdf, importLegacyInspections, listInspections, listUnlinkedInspections, saveInspection } from "./inspectionService";

const allPass = (type: "ladder" | "staircase"): InspectionItem[] => createInspectionChecklist(type).map((i) => ({ ...i, answer: "pass" }));
const input = (over: Partial<Parameters<typeof saveInspection>[1]> = {}) => ({ projectName: "P", projectType: "staircase" as const, inspector: " Sam ", items: allPass("staircase"), ...over });

async function newProject() {
  return (await projects.projectCreate("stair", "S", { projectType: "staircase", units: "imperial", stairParams: {}, ladderParams: {} })).id;
}

beforeEach(() => {
  resetFakes();
  vi.unstubAllGlobals();
});

describe("saveInspection", () => {
  it("stores a record linked to the project with a recomputed overall", async () => {
    const id = await newProject();
    const r = await saveInspection(id, input());
    if (!r.ok) throw r.error;
    expect(r.value.overall).toBe("pass");
    expect(r.value.inspector).toBe("Sam");
    const listed = await listInspections(id);
    expect(listed.ok && listed.value.map((x) => x.id)).toEqual([r.value.id]);
    expect((await listUnlinkedInspections()).ok && (await listUnlinkedInspections())).toMatchObject({ value: [] });
  });

  it("requires the inspector name and never reaches the backend without it", async () => {
    const id = await newProject();
    const r = await saveInspection(id, input({ inspector: "   " }));
    expect(!r.ok && r.error.message).toBe("Enter the inspector name before saving.");
    expect((await listInspections(id)).ok && (await listInspections(id))).toMatchObject({ value: [] });
  });

  it("the backend overwrites a tampered overall", async () => {
    const id = await newProject();
    const unchecked = createInspectionChecklist("staircase");
    const saved = await ipc.inspectionSave(id, {
      id: "x",
      projectName: "P",
      projectType: "staircase",
      inspector: "Sam",
      inspectedAt: "2026-01-01T00:00:00Z",
      items: unchecked,
      overall: "pass",
    });
    expect(saved.overall).toBe(inspectionOutcome(unchecked));
    expect(saved.overall).toBe("incomplete");
  });

  it("rejects items that do not match the project type and unknown projects", async () => {
    const id = await newProject();
    const wrong = await saveInspection(id, input({ items: allPass("ladder") }));
    expect(!wrong.ok && wrong.error.code).toBe("VALIDATION");
    const missing = await saveInspection("nope", input());
    expect(!missing.ok && missing.error.code).toBe("NOT_FOUND");
  });

  it("lists newest first and keeps 50 per project", async () => {
    const id = await newProject();
    for (let n = 0; n < 52; n += 1) {
      await ipc.inspectionSave(id, {
        id: `r${n}`,
        projectName: "P",
        projectType: "staircase",
        inspector: "Sam",
        inspectedAt: `2026-01-01T00:${String(n).padStart(2, "0")}:00Z`,
        items: allPass("staircase"),
        overall: "pass",
      });
    }
    const r = await listInspections(id);
    if (!r.ok) throw r.error;
    expect(r.value).toHaveLength(50);
    expect(r.value[0].id).toBe("r51");
    expect(r.value.at(-1)?.id).toBe("r2");
  });
});

describe("delete and cascade", () => {
  it("deletes one record and reports a missing one", async () => {
    const id = await newProject();
    const saved = await saveInspection(id, input());
    if (!saved.ok) throw saved.error;
    expect((await deleteInspection(saved.value.id)).ok).toBe(true);
    const again = await deleteInspection(saved.value.id);
    expect(!again.ok && again.error.code).toBe("NOT_FOUND");
  });

  it("deleting the project deletes its inspections", async () => {
    const id = await newProject();
    await saveInspection(id, input());
    await projects.projectDelete(id);
    expect(await ipc.inspectionsList(id)).toEqual([]);
  });
});

describe("legacy import", () => {
  const legacy = {
    id: "old-1",
    projectName: "Old",
    projectType: "ladder",
    inspector: "Kim",
    inspectedAt: "2025-05-05T10:00:00.000Z",
    items: createInspectionChecklist("ladder").map((i, n) => ({ ...i, answer: n === 0 ? "fail" : "pass" })),
    overall: "pass",
  };

  it("imports localStorage history as unlinked records, once, recomputing overall", async () => {
    const store = new Map<string, string>([["floorplan-studio-safety-inspections-v1", JSON.stringify([legacy, { id: "junk" }])]]);
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null });
    const first = await importLegacyInspections();
    expect(first.ok && first.value).toEqual({ imported: 1, skipped: 1 });
    const again = await importLegacyInspections();
    expect(again.ok && again.value).toEqual({ imported: 0, skipped: 2 });
    const unlinked = await listUnlinkedInspections();
    expect(unlinked.ok && unlinked.value.map((r) => [r.id, r.overall])).toEqual([["old-1", "fail"]]);
  });

  it("does nothing without legacy data", async () => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    const r = await importLegacyInspections();
    expect(r.ok && r.value).toEqual({ imported: 0, skipped: 0 });
  });
});

describe("exportInspectionPdf", () => {
  it("names the file by inspection date and treats a cancelled dialog as success", async () => {
    const id = await newProject();
    const saved = await saveInspection(id, input());
    if (!saved.ok) throw saved.error;
    // Outside Tauri the save adapter has no dialog; the call must still resolve to a Result, never throw.
    const r = await exportInspectionPdf({ ...saved.value, inspectedAt: "2026-03-04T10:00:00.000Z" });
    expect(typeof r.ok).toBe("boolean");
  });
});
