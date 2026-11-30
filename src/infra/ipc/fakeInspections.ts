import { AppError } from "../../domain/shared/errors";
import { inspectionOutcome, type InspectionItem, type InspectionRecord } from "../../domain/stairs/inspection";
import { inspectionRecordSchema } from "../../domain/inspections/inspection.schema";
import { fakeProjectExists } from "./fakeProjects";

type Args = Record<string, unknown> | undefined;
type Row = { projectId: string | null; record: InspectionRecord };

const KEEP = 50;
let rows: Row[] = [];

export function resetFakeInspections(): void {
  rows = [];
}

const clone = <T>(v: T): T => structuredClone(v);
const sameIds = (a: InspectionItem[], expected: string[]) => a.length === expected.length && expected.every((id) => a.some((i) => i.id === id));

const LADDER = ["rails", "rungs", "labels", "surface", "setup", "access", "area", "load"];
const STAIR = ["treads", "handrail", "surface", "openings", "structure", "clearance"];

/** Mirrors the Rust validation: checklist ids per type, trimmed inspector, notes, recomputed `overall`. */
function normalize(raw: unknown): InspectionRecord {
  const parsed = inspectionRecordSchema.safeParse(raw);
  if (!parsed.success) throw new AppError("VALIDATION", "Inspection record is incomplete.");
  const record: InspectionRecord = { ...parsed.data, inspector: parsed.data.inspector.trim() };
  if (!record.inspector) throw new AppError("VALIDATION", "Enter the inspector name before saving.");
  if (!sameIds(record.items, record.projectType === "ladder" ? LADDER : STAIR)) {
    throw new AppError("VALIDATION", "Inspection items do not match the checklist for this project type.");
  }
  if (record.items.some((i) => [...i.note].length > 1000)) throw new AppError("VALIDATION", "Inspection notes must be 1000 characters or fewer.");
  return { ...record, overall: inspectionOutcome(record.items) };
}

const prune = (projectId: string | null) => {
  const group = rows.filter((r) => r.projectId === projectId).sort((a, b) => b.record.inspectedAt.localeCompare(a.record.inspectedAt));
  const drop = new Set(group.slice(KEEP).map((r) => r.record.id));
  rows = rows.filter((r) => !drop.has(r.record.id));
};

export const inspectionHandlers: Record<string, (args: Args) => unknown> = {
  inspections_list: (a) =>
    rows
      .filter((r) => r.projectId === (typeof a?.projectId === "string" ? a.projectId : null))
      .map((r) => clone(r.record))
      .sort((x, y) => y.inspectedAt.localeCompare(x.inspectedAt)),
  inspection_save: (a) => {
    const input = a?.input as { projectId: string; record: unknown };
    if (!fakeProjectExists(input.projectId)) throw new AppError("NOT_FOUND", "Project was not found.");
    const record = normalize(input.record);
    if (rows.some((r) => r.record.id === record.id)) throw new AppError("CONFLICT", "This inspection was already saved.");
    rows.push({ projectId: input.projectId, record });
    prune(input.projectId);
    return clone(record);
  },
  inspection_delete: (a) => {
    const before = rows.length;
    rows = rows.filter((r) => r.record.id !== a?.id);
    if (rows.length === before) throw new AppError("NOT_FOUND", "Inspection was not found.");
    return null;
  },
  legacy_import_inspections: (a) => {
    const result = { imported: 0, skipped: 0 };
    if (!Array.isArray(a?.raw)) return result;
    for (const entry of a.raw.slice(0, KEEP)) {
      try {
        const record = normalize(entry);
        if (rows.some((r) => r.record.id === record.id)) throw new Error("duplicate");
        rows.push({ projectId: null, record });
        result.imported += 1;
      } catch {
        result.skipped += 1;
      }
    }
    prune(null);
    return result;
  },
};

/** Deleting a project deletes its inspections (ON DELETE CASCADE in SQLite). */
export function cascadeFakeInspections(projectId: string): void {
  rows = rows.filter((r) => r.projectId !== projectId);
}
