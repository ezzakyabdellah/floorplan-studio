import { z } from "zod";
import { call } from "./client";
import {
  legacyImportResultSchema,
  projectSchema,
  projectSummarySchema,
  revisionSchema,
  type ProjectKind,
} from "../../domain/projects/project.schema";

export const projectsList = (kind?: ProjectKind) =>
  call("projects_list", { kind: kind ?? null }, z.array(projectSummarySchema));

export const projectGet = (id: string) => call("project_get", { id }, projectSchema);

export const projectCreate = (kind: ProjectKind, name: string, doc: unknown) =>
  call("project_create", { input: { kind, name, doc } }, projectSchema);

export const projectSave = (id: string, doc: unknown, expectedUpdatedAt: string) =>
  call("project_save", { input: { id, doc, expectedUpdatedAt } }, projectSummarySchema);

export const projectRename = (id: string, name: string) => call("project_rename", { id, name }, projectSummarySchema);

export const projectDuplicate = (id: string, name?: string) =>
  call("project_duplicate", { id, name: name ?? null }, projectSchema);

export const projectDelete = (id: string) => call("project_delete", { id }, z.null());

export const revisionsList = (projectId: string) => call("revisions_list", { projectId }, z.array(revisionSchema));

export const revisionCreate = (projectId: string, label: string) =>
  call("revision_create", { projectId, label }, revisionSchema);

export const revisionRestore = (revisionId: string) => call("revision_restore", { revisionId }, projectSchema);

export const legacyImportStairLibrary = (raw: unknown) =>
  call("legacy_import_stair_library", { raw }, legacyImportResultSchema);
