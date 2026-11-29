# Feature: Safety Inspection

## Goal & Current Behavior
- A pre-use safety checklist for the stair or ladder (pass / fail / N/A with notes and an inspector name), an overall outcome, and a PDF report.
- Legacy: `src/engineering/safetyInspection.ts` (`createInspectionChecklist`, `inspectionOutcome`, `makeInspectionRecord`,
  `buildInspectionReportPdf`), and the inspection section of `src/components/stairs/ProductionTools.tsx`.
- Legacy history lives in localStorage key `floorplan-studio-safety-inspections-v1`. It is a global list (newest first, capped at 50),
  linked to projects by `projectName` only. Saving also writes the PDF `inspection-YYYY-MM-DD.pdf`. The rebuild links records by `projectId`.

## Data & API Contracts
- `InspectionItem { id, label, citation, answer: unchecked|pass|fail|na, note }`.
- `InspectionRecord { id, projectName, projectType, inspector, inspectedAt, items[], overall: pass|fail|incomplete }`.
- Table `inspections` (ARCHITECTURE.md), with `items_json` holding `InspectionItem[]`.
- Commands:
  - `inspections_list({ projectId? }) -> InspectionRecord[]`, sorted by `inspectedAt` descending (no id → unlinked legacy records)
  - `legacy_import_inspections(raw: unknown) -> { imported, skipped }` (`project_id = NULL`, idempotent by id)
  - `inspection_save({ projectId, record }) -> InspectionRecord` (Rust recomputes `overall`)
  - `inspection_delete(id)`
- `domain/stairs/inspection.ts` (checklists, outcome, record factory with injected id/clock).
  `domain/production/inspectionPdf.ts` (pure PDF bytes).

## Edge Cases & Rules
- Checklist by type:
  - Ladder (8): rails, rungs, labels, surface, setup, access, area, load. OSHA 29 CFR 1910.23 citations.
  - Stair (6): treads, handrail, surface, openings, structure, clearance. OSHA 1910.22/.25/.28/.29 citations.
  Labels and citations are ported verbatim.
- Outcome: any `fail` → `fail`. Else any `unchecked`, or no `pass` at all → `incomplete`. Else `pass`.
- `overall` is always recomputed (TS and Rust); a client-sent value is never trusted.
- The inspector name is trimmed and required to save. Notes are ≤ 1000 chars each. Items must match the checklist ids for the project type.
- Keep the newest 50 records per project (legacy cap). Saving a record also offers the PDF export.
- Changing projectType after an inspection does not mutate old records; they keep their own item set.
- The PDF escapes text and includes the date, inspector, project, each item with answer/note/citation, the overall result, and the disclaimer.

## Rebuild Checklist
- [ ] Step 1: port checklist/outcome/record + PDF builder; zod + Rust DTO; `db/inspections_repo.rs`.
- [ ] Step 2: `services/inspections.rs` (validate ids vs type, recompute overall) + commands; TS `inspectionService`.
- [ ] Step 3: `features/inspection/{InspectionForm,InspectionHistory}.tsx` with PDF export.
- [ ] Step 4: port `safetyInspection.test.ts`; outcome truth table; Rust test that a tampered `overall` is overwritten; cascade-on-project-delete; legacy import.
