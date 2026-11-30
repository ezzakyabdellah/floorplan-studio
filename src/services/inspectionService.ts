import { AppError, DomainError } from "../domain/shared/errors";
import { createId } from "../domain/shared/ids";
import { err, ok, type Result } from "../domain/shared/result";
import type { LegacyImportResult } from "../domain/projects/project.schema";
import { buildInspectionReportPdf } from "../domain/production/inspectionPdf";
import { inspectionProblem, makeInspectionRecord, type InspectionItem, type InspectionRecord } from "../domain/stairs/inspection";
import type { ProjectType } from "../domain/stairs/types";
import { toAppError } from "../infra/ipc/client";
import * as ipc from "../infra/ipc/inspections";
import { readLegacyInspections } from "../infra/storage/legacyInspections";
import { saveFile } from "./exportService";

async function wrap<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await fn());
  } catch (e) {
    return err(e instanceof DomainError ? e.toAppError() : toAppError(e));
  }
}

export const listInspections = (projectId: string) => wrap(() => ipc.inspectionsList(projectId));

/** Records from the legacy global history that were never linked to a project. */
export const listUnlinkedInspections = () => wrap(() => ipc.inspectionsList());

export type NewInspection = {
  projectName: string;
  projectType: ProjectType;
  inspector: string;
  items: InspectionItem[];
};

/** The backend re-validates and recomputes `overall`; the stored record is what comes back. */
export async function saveInspection(projectId: string, input: NewInspection): Promise<Result<InspectionRecord>> {
  const record = makeInspectionRecord({ ...input, id: createId(), now: new Date().toISOString() });
  const problem = inspectionProblem(record);
  if (problem) return err(new AppError("VALIDATION", problem));
  return wrap(() => ipc.inspectionSave(projectId, record));
}

export const deleteInspection = (id: string) => wrap(async () => void (await ipc.inspectionDelete(id)));

/** Writes the PDF report. A cancelled dialog is ok(null). */
export const exportInspectionPdf = (record: InspectionRecord) =>
  saveFile(`inspection-${record.inspectedAt.slice(0, 10)}.pdf`, "pdf", buildInspectionReportPdf(record));

/** Runs at startup; idempotent by id in Rust. */
export const importLegacyInspections = (): Promise<Result<LegacyImportResult>> =>
  wrap(async () => {
    const raw = readLegacyInspections();
    if (raw === null) return { imported: 0, skipped: 0 };
    return ipc.legacyImportInspections(raw);
  });
