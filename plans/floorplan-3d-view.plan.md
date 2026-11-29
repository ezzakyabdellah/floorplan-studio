# Feature: Floor Plan 3D View

## Goal & Current Behavior
- Live 3D extrusion of the floor plan: walls with door/window cut-outs, glTF furniture, orbit controls, sunny/night lighting.
- Legacy: `src/components/canvas/Canvas3D.tsx`, `src/components/canvas/ExtrudedWall.tsx`, `src/components/canvas/FurnitureModel.tsx`,
  `src/utils/geometry.ts` (`getWallIntervals`, `getSolidIntervals`, `getSceneBounds`), `src/utils/furnitureScale.ts`
  (`uniformFurnitureModelScale`), `public/models/furniture/kaykit/*` (CC0, see `LICENSE.txt`), `docs/screenshots/03-*.png`, `04-*.png`.

## Data & API Contracts
- Input: `FloorPlanDoc` plus prefs `floorplan.environment` (`sunny|night`) and `floorplan.showFurniture`. No new persistence.
- `domain/floorplan/extrusion.ts` (pure): `wallSegments(wall, openings) -> { solid: Interval[], doors: Interval[], windows: Interval[] }`.
  Door height is 6.8 ft. A window has a 3 ft sill and is 3.8 ft tall (lintel above both).
- `features/floorplan-3d/{Scene3D,ExtrudedWall,FurnitureModel,EnvironmentToggle}.tsx`.
- Catalog asset map: `domain/furniture/catalog.ts` kind → `{ gltf, width, depth, height }`.

## Edge Cases & Rules
- Openings are clamped to the wall length. Overlapping intervals merge. Zero-length solids are skipped.
- Furniture model scale = `uniformFurnitureModelScale(assetBounds, catalogSize)`, so proportions are preserved.
  Models without an asset fall back to a box.
- `showFurniture=false` hides furniture and clears the furniture selection and drag state.
- Camera refits to `getSceneBounds` only when `revision` changes (load/import/reset), never on every edit.
- The night environment boosts the light span factor (4.8 vs 3.8 sunny). Keep the visual parity shown in screenshots 03/04.
- Asset loading must be lazy, and a failed glTF load must not crash the scene (error boundary per model).
- All assets load from `self` (CSP). No remote textures.

## Rebuild Checklist
- [ ] Step 1: `extrusion.ts` interval math + catalog asset map; types for render props.
- [ ] Step 2: none (no backend); selectors in `floorPlanStore` for render-ready data (memoized).
- [ ] Step 3: Scene3D, ExtrudedWall, FurnitureModel with Suspense/error boundary, environment toggle bound to settings.
- [ ] Step 4: unit tests for interval cutting (edge, overlap, clamp); port `furnitureScale.test.ts`; visual smoke test (render without throw).
