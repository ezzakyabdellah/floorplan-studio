import { DomainError } from "../domain/shared/errors";
import { createId } from "../domain/shared/ids";
import { err, ok, type Result } from "../domain/shared/result";
import type { FloorPlanDoc } from "../domain/floorplan/types";
import { createDefaultScene } from "../domain/floorplan/defaultScene";
import { parsePlanText, serializePlanText } from "../domain/floorplan/planText";
import { parseSceneFile, sanitizeScene, serializeSceneFile } from "../domain/floorplan/sceneFile";
import { createDefaultStairDoc, parseStairDoc, type StairDoc } from "../domain/stairs/stairDoc";
import type { LegacyImportResult, Project, ProjectKind, ProjectSummary, Revision } from "../domain/projects/project.schema";
import { toAppError } from "../infra/ipc/client";
import * as ipc from "../infra/ipc/projects";
import { openTextFile, saveTextFile } from "../infra/files/sceneFiles";
import { readLegacyStairLibrary } from "../infra/storage/legacyStairLibrary";

async function wrap<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await fn());
  } catch (e) {
    return err(e instanceof DomainError ? e.toAppError() : toAppError(e));
  }
}

export type OpenProject =
  | { summary: ProjectSummary; kind: "floorplan"; doc: FloorPlanDoc }
  | { summary: ProjectSummary; kind: "stair"; doc: StairDoc };

const summaryOf = ({ doc: _doc, ...summary }: Project): ProjectSummary => {
  void _doc;
  return summary;
};

/** Stored documents are re-validated on load; derived values are never trusted from storage. */
export function toOpenProject(project: Project): OpenProject {
  const summary = summaryOf(project);
  return summary.kind === "floorplan"
    ? { summary, kind: "floorplan", doc: sanitizeScene(project.doc, createId, { allowEmpty: true }) }
    : { summary, kind: "stair", doc: parseStairDoc(project.doc) };
}

/** New floor plans start as the default 20×15 ft room with a front door. */
export const newFloorPlanDoc = (name: string): FloorPlanDoc => ({ ...createDefaultScene(), name });

export const listProjects = (kind?: ProjectKind) => wrap(() => ipc.projectsList(kind));

export const openProject = (id: string) => wrap(async () => toOpenProject(await ipc.projectGet(id)));

export const createProject = (kind: ProjectKind, name: string) =>
  wrap(async () => {
    const doc = kind === "floorplan" ? newFloorPlanDoc(name.trim() || "Untitled Floor Plan") : createDefaultStairDoc();
    return toOpenProject(await ipc.projectCreate(kind, name, doc));
  });

export const saveProject = (id: string, doc: unknown, expectedUpdatedAt: string) =>
  wrap(() => ipc.projectSave(id, doc, expectedUpdatedAt));

export const renameProject = (id: string, name: string) => wrap(() => ipc.projectRename(id, name));

export const duplicateProject = (id: string, name?: string) =>
  wrap(async () => toOpenProject(await ipc.projectDuplicate(id, name)));

export const deleteProject = (id: string) => wrap(async () => void (await ipc.projectDelete(id)));

export const listRevisions = (projectId: string) => wrap(() => ipc.revisionsList(projectId));

export const createRevision = (projectId: string, label: string): Promise<Result<Revision>> =>
  wrap(() => ipc.revisionCreate(projectId, label));

export const restoreRevision = (revisionId: string) =>
  wrap(async () => toOpenProject(await ipc.revisionRestore(revisionId)));

/** Opening a scene file creates a new floor-plan project. Returns null if the dialog was cancelled. */
export const importSceneFile = () =>
  wrap(async () => {
    const raw = await openTextFile();
    if (raw === null) return null;
    const scene = parseSceneFile(raw, createId);
    return toOpenProject(await ipc.projectCreate("floorplan", scene.name ?? "Imported Floor Plan", scene));
  });

/** Exports the SceneFile v1 JSON unchanged. Returns the saved path, or null if cancelled. */
export const exportSceneFile = (doc: FloorPlanDoc, name: string) =>
  wrap(() => saveTextFile(serializeSceneFile(doc), `${name.trim().replace(/[\\/:*?"<>|]+/g, "-") || "floorplan"}.json`));

/** Runs at startup; idempotent by id in Rust. */
export const importLegacyStairLibrary = (): Promise<Result<LegacyImportResult>> =>
  wrap(async () => {
    const raw = readLegacyStairLibrary();
    if (raw === null) return { imported: 0, skipped: 0 };
    return ipc.legacyImportStairLibrary(raw);
  });


const safeName = (name: string) => name.trim().replace(/[\\/:*?"<>|]+/g, "-") || "floorplan";

/** Exports the diffable plan-text form. Returns the saved path, or null if cancelled. */
export const exportPlanTextFile = (doc: FloorPlanDoc, name: string) =>
  wrap(() => saveTextFile(serializePlanText({ ...doc, name }), `${safeName(name)}.plan`, "plan"));

/** Reads a plan-text file into a document. Returns null if the dialog was cancelled. */
export const readPlanTextFile = () =>
  wrap(async () => {
    const raw = await openTextFile("plan");
    return raw === null ? null : parsePlanText(raw, createId);
  });
