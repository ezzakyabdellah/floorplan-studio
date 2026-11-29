# Feature: Floor Plan Editor (2D)

## Goal & Current Behavior
- 2D drafting of walls, doors, windows, and furniture, with selection, snapping, grid, zoom/pan, units, and live dimensions.
- Legacy: `src/store/floorPlanStore.ts`, `src/types/floorplan.ts`, `src/utils/geometry.ts`, `src/utils/floorPlanUnits.ts`,
  `src/components/canvas/Canvas2D.tsx`, `src/components/layout/AppShell.tsx` (toolbar, inspector, file menu), `src/store/floorPlanStore.test.ts`.

## Data & API Contracts
- `Wall { id, x1, y1, x2, y2, thickness, height }`. `Opening { id, wallId, type: 'door'|'window', positionOnWall: 0..1, width }`.
  `Furniture { id, roomId, kind, source, roomLabel, x, y, width, depth, height, rotation, confidence }`. All lengths are in feet.
- `DEFAULTS`: wallThickness 0.5, wallHeight 8, doorWidth 3, windowWidth 4, doorHeight 6.8, windowSill 3, windowHeight 3.8,
  minDoorWidthInches 32.
- `domain/floorplan/sceneOps.ts` (pure): `addWall`, `updateWall`, `deleteWall`, `addOpening`, `updateOpening`, `deleteOpening`,
  `addFurniture`, `updateFurniture`, `deleteFurniture`, `importPlan`. Each takes `(doc, args, ids)` and returns a new doc.
- `state/floorPlanStore.ts`: `{ projectId, doc, revision, ui: { activeTool, activeView, selection, panel } }`.
  Autosave goes through `projectService`.
- Persisted prefs come from settings: `floorplan.displayUnit`, `showFurniture`, `environment`, `furnitureScaleFactor`.

## Edge Cases & Rules
- New project scene: a 20×15 ft rectangle (walls `wall-north/east/south/west`) and one door on `wall-south` at 0.32 with width 3.
- addOpening: the wall must exist and have length > 0, else null. Default width is by type. Position is clamped to
  [h, 1−h] with h = min(0.45, width/length/2). Reject if any opening on the same wall is closer than
  `(wA+wB)/2 + 0.25` ft (center distance × length). On success, select it.
- deleteWall cascades its openings and clears selection that points at deleted items.
- Selection is exclusive: one of wall, opening, or furniture. Adding an item selects it.
- Wall drawing: a click sets the start and a click commits. Segments < 0.5 ft are ignored. Escape cancels the draft.
- Snapping: snap to the nearest wall endpoint within 0.8 ft, else round to a 0.5 ft grid. Endpoint drags use the same rule.
- Delete/Backspace removes the selected opening, then wall, then furniture. Shortcuts are ignored while focus is in
  input/textarea/select/contenteditable. Space+drag pans. Scroll zooms (×0.8 / ×1.25 buttons).
- importPlan: remap every wall/opening id, drop openings whose wall is unknown, replace (default) clears furniture and sets the name,
  switch to the 3D view, and reset the tool to select. `revision++` on load/import/reset (drives the camera refit).
- Compliance panel and AI panel are mutually exclusive (opening one closes the other).
- Display unit is view-only (`ft|in|mm|cm|m`). The grid step comes from `gridStepFor(unit, zoom)`.

## Rebuild Checklist
- [ ] Step 1: types + zod (`FloorPlanDoc`), `domain/floorplan/{geometry,units,sceneOps,defaultScene}.ts`.
- [ ] Step 2: `floorPlanStore` (pure ops + injected ids), autosave wiring, undo stack (optional: snapshot of doc on each op).
- [ ] Step 3: `features/floorplan-editor/{Canvas2D,Toolbar,Inspector,FileMenu}.tsx`, split from the 1.3k-line legacy component.
- [ ] Step 4: port `floorPlanStore.test.ts` and `floorPlanUnits.test.ts`; sceneOps tests for clamp/overlap/cascade/import remap; canvas interaction tests.
