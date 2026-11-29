# Feature: Stair 3D Viewport

## Goal & Current Behavior
- An interactive 3D model of the staircase or ladder (flights, landings, spiral treads, stringers, balusters, headroom profile), with PNG capture.
- Legacy: `src/engineering/stair3d.ts` (`buildStair3DLayout`, `buildLadder3DLayout`, `buildSpiralStringerPath`,
  `spiralPlanPoint`, `estimateStairBoundsFromSketch`, `calculateHeadroomProfile`), `src/components/stairs/Stair3DViewport.tsx`
  (1.3k lines), `src/engineering/viewportExport.ts` (`exportViewportPng`), `docs/screenshots/06-stair-3d.png`.

## Data & API Contracts
- Pure layout types: `Point3`, `StairFlight3D`, `StairLanding3D`, `SpiralTread3D`, `Stair3DLayout`, `Beam3D`, `Ladder3DLayout`, `HeadroomProfile`.
- `domain/stairs/layout3d.ts`: `buildStair3DLayout(doc)`, `buildLadder3DLayout(doc)`, `calculateHeadroomProfile(doc)`.
  All are pure, in project units, and use the same geometry as `stair-calculator`.
- `features/stair-studio/viewport/{StairViewport,FlightMesh,SpiralMesh,LadderMesh,HeadroomOverlay}.tsx`.
- Export: `services/exportService.savePng(canvas, 'stairs-ladders-3d-view.png')` → `infra/files` save dialog.

## Edge Cases & Rules
- The 3D layout must use the same step/tread counts and unit rise/run as `calculateStairGeometry`. No independent math.
- L/U-shaped flights split risers ceil(steps/2) and treads ceil(treads/2), with a landing of `landingLength` × `width`
  (consistent with the BOM stringer split).
- Spiral: treads follow `spiralPlanPoint` over `spiralTurns`. The stringer path comes from `buildSpiralStringerPath`.
- The headroom overlay uses the measured `headroomClearance` when present. Otherwise it shows an "unmeasured" state, never a derived pass.
- Rendering converts project units to scene units once (inches or mm → feet via `projectUnitsToFeet`).
- PNG capture requires `preserveDrawingBuffer` or a render-then-capture. A failed blob gives "Could not capture the 3D viewport."
  A cancelled save dialog returns null and is not an error.
- Large spiral turn counts (≤ 4) must stay interactive: instance repeated meshes.

## Rebuild Checklist
- [ ] Step 1: port `stair3d.ts` as pure `layout3d.ts` with shared geometry imports.
- [ ] Step 2: `exportService.savePng` (infra dialog + fs write; browser download fallback).
- [ ] Step 3: split viewport into mesh components with instancing; camera presets; capture button.
- [ ] Step 4: port `stair3d.test.ts`; consistency test (layout counts == geometry counts for all styles); export cancel test.
