# Feature: AI Floor Plan Generation

## Goal & Current Behavior
- Turn a natural-language brief into a floor plan through 3 validated AI passes, a deterministic layout solver, and a bounded
  critique/repair loop. Pasting a semantic plan as JSON skips the AI passes.
- Legacy: `src/services/floorPlanAiService.ts` (`generateFloorPlanFromPrompt`, `parseGeneratedFloorPlan`, `parsePastedFloorPlan`,
  pass schemas, repair), `src/services/floorPlanLayoutSolver.ts` (`solveFloorPlanLayout`, `validateSemanticFloorPlan`),
  `src/services/floorPlanLayoutCritique.ts` (`critiqueFloorPlanLayout`), and the generate tab in `src/components/ui/LocalAiAssistant.tsx`.

## Data & API Contracts
- `SemanticFloorPlan { grid_unit_m, entrance_room, rooms: SemanticRoom[], links: SemanticLink[] }`
  - `SemanticRoom { id, type, area_m2, zone: front|core|private|service, windows }`
  - `SemanticLink { from, to, connection: door|open|arch }`
- `SolvedRoom { id, type, zone, area_m2, x_m, y_m, width_m, height_m }`.
  `GeneratedFloorPlan { name, walls, openings, rooms, warnings }`.
- `LayoutDiagnostic.code` = `room-overlap|disconnected-geometry|missing-shared-wall|link-without-opening|unreachable-room|
  no-exterior-wall|missing-entrance-exterior|not-compact|room-area-drift|area-drift`.
- Domain `domain/layout/{semanticPlan.schema,solver,critique}.ts` (pure). Service `services/floorPlanGenerationService.ts`.
- Result → `floorPlanStore.importPlan(plan.walls, plan.openings, { replace: true, name: plan.name })`.

## Edge Cases & Rules
- The brief is trimmed and required ("Describe the rooms and dimensions you want first."), ≤ 1,200 chars
  ("Keep the floor-plan description under 1,200 characters."). Defaults: numContext 8192, timeout 300 s.
- Passes, in order, each schema-constrained and validated before the next:
  1. `pass-1-room-program`, 2048 tokens
  2. `pass-2-circulation` (links), 1536 tokens
  3. `pass-3-windows`, 1024 tokens
  Collapsed zones are normalized after pass 1.
- Per pass: up to 5 attempts per batch, each retry prompt carrying the validation error. After a failed batch, ask
  `onRetryLimit({ stage, attempts, batch, error })`: true → new batch, false → fail.
- Semantic validation:
  - Only the keys `grid_unit_m|entrance_room|rooms|links` are allowed.
  - `grid_unit_m` in [0.1, 2]. `entrance_room` is a non-empty, already-trimmed room id. rooms has 1–32 entries with unique ids.
  - Links reference known rooms and must keep the graph connected.
- Repair loop: at most 2 repairs while diagnostics are non-empty. A patch may change only zone/area of known rooms and links, must
  keep the rooms connected, and must change the plan. Leftover diagnostics become `warnings` (the plan still imports).
- Critique tolerances: area drift 0.2, room area drift 0.25 (or 1 m² absolute), compactness fill ≥ 0.78.
- Paste path: an entrance fallback is allowed, with no repair (`solveWithoutRepair`).
- Progress markers stream to the UI (`[Room program validated.]`, `[Layout critique: repair n/2]`).

## Rebuild Checklist
- [ ] Step 1: zod schemas for the 3 passes + repair patch + semantic plan; port solver & critique as pure modules.
- [ ] Step 2: generation service (pass runner with retry/batch, repair loop) on `aiClient.generateJson`; paste parser.
- [ ] Step 3: generate tab: brief input with counter, streamed progress, retry-limit dialog, paste-JSON mode, warnings list.
- [ ] Step 4: port `floorPlanAiService.test.ts`, `floorPlanLayoutSolver.test.ts`, `floorPlanLayoutCritique.test.ts`; retry/repair tests with a scripted fake AI.
