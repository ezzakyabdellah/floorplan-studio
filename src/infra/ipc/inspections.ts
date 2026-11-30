import { z } from "zod";
import { call } from "./client";
import { inspectionRecordSchema } from "../../domain/inspections/inspection.schema";
import { legacyImportResultSchema } from "../../domain/projects/project.schema";

export const inspectionsList = (projectId?: string) =>
  call("inspections_list", { projectId: projectId ?? null }, z.array(inspectionRecordSchema));

export const inspectionSave = (projectId: string, record: unknown) =>
  call("inspection_save", { input: { projectId, record } }, inspectionRecordSchema);

export const inspectionDelete = (id: string) => call("inspection_delete", { id }, z.null());

export const legacyImportInspections = (raw: unknown) =>
  call("legacy_import_inspections", { raw }, legacyImportResultSchema);
