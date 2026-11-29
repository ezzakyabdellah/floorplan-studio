# Feature: Project Library

## Goal & Current Behavior
- Create, list, open, rename, duplicate, delete, autosave, and revision floor-plan and stair projects. Import/export scene JSON.
- Legacy: `src/engineering/projectLibrary.ts` (stair-only library in localStorage key `floorplan-studio-stair-projects-v1`,
  `LocalProject`, `addProjectRevision`, `duplicateLocalProject`), `src/utils/fileIO.ts` (`buildSceneFile`, `parseSceneFile`,
  `saveSceneFile`, `openSceneFile`), `src/components/layout/ProjectStartScreen.tsx`, the library section of
  `src/components/stairs/ProductionTools.tsx`, the file import/export in `src/components/layout/AppShell.tsx`, and `src/App.tsx`.
- Legacy floor plans have no library (file-only). Stair projects have no file export.

## Data & API Contracts
- Tables `projects` and `revisions` (ARCHITECTURE.md). `doc_json` is `FloorPlanDoc` or `StairDoc`, `doc_version=1`.
- `ProjectSummary = { id, kind, name, createdAt, updatedAt, revisionCount }`. `Project = ProjectSummary & { doc }`.
- Commands:
  - `projects_list({ kind? }) -> ProjectSummary[]`, sorted by `updatedAt` descending
  - `project_get(id) -> Project`
  - `project_create({ kind, name, doc }) -> Project`
  - `project_save({ id, doc, expectedUpdatedAt }) -> ProjectSummary`, returns CONFLICT if the token is stale
  - `project_rename({ id, name })`
  - `project_duplicate({ id, name? }) -> Project`
  - `project_delete(id)`
  - `revisions_list(projectId) -> Revision[]`
  - `revision_create({ projectId, label }) -> Revision` (snapshots the current doc)
  - `revision_restore(revisionId) -> Project`
  - `legacy_import_stair_library(raw: unknown) -> { imported, skipped }`
- TS: `services/projectService.ts` (autosave debounce 1000 ms), `domain/floorplan/sceneFile.ts` (parse/build),
  `features/home/*`, `infra/files/*`.

## Edge Cases & Rules
- Names are trimmed. An empty name becomes `Untitled project` (stair) or `Untitled Floor Plan` (floor plan).
  An empty revision label becomes `Revision N` (N = count + 1).
- Duplicate: default name `<name> copy`. The project and every revision get new ids, and doc payloads are deep-copied.
- Scene import sanitization (`parseSceneFile`, must match exactly):
  - Invalid JSON → "The selected file is not valid JSON."
  - No `walls` array → "This file does not look like a FloorPlan Studio scene."
  - Walls: drop rows with non-finite coordinates or length < 0.05 ft. thickness = max(0.05, value ?? 0.5);
    height = max(1, value ?? 8). Drop duplicate ids. Generate missing ids.
  - Openings: drop rows whose `wallId` is unknown or whose type is not `door|window`. positionOnWall is clamped to [0.02, 0.98]
    (default 0.5). width = max(0.5, value ?? 3).
  - Furniture: drop rows whose kind is not in the catalog, with non-finite fields, or with size ≤ 0. confidence is clamped to [0, 1].
    source must be `gemini|local-llm`, otherwise `geometry`. roomId = max(0, floor). roomLabel defaults to `Room`.
  - Zero valid walls → "The scene does not contain any valid walls."
  - `furnitureScaleFactor` is normalized to [0.1, 3]. Loading rescales furniture by `current/fileFactor`.
- Opening a scene file creates a new floor-plan project. Export writes `SceneFile` v1 JSON (pretty, 2-space indent) unchanged.
- Stair doc load re-validates through the stair normalizer and recomputes metrics. Unsupported doc → "Saved project has an unsupported format."
- Legacy library import skips invalid projects and revisions individually, is idempotent by id, and keeps the original timestamps.
- Delete cascades revisions and inspections, and the UI asks for confirmation.

## Rebuild Checklist
- [ ] Step 1: `FloorPlanDoc`/`StairDoc` zod schemas + Rust DTOs; `db/projects_repo.rs`, `db/revisions_repo.rs`.
- [ ] Step 2: `services/projects.rs` (concurrency token, cascade, duplicate), commands, legacy import; TS `projectService` + autosave.
- [ ] Step 3: Home screen (new/open file/recent list for both kinds), revision drawer, rename/duplicate/delete actions.
- [ ] Step 4: port `projectLibrary.test.ts` and the scene-parse tests; tests for CONFLICT, cascade, legacy import with corrupt rows, export round-trip.
