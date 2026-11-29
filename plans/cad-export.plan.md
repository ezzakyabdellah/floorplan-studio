# Feature: CAD Export (DXF / STL)

## Goal & Current Behavior
- Export the stair/ladder design as a 2D DXF (plan/elevation lines and arcs) and a 3D STL mesh for CAD/CAM and 3D printing.
- Legacy: `src/engineering/cadExports.ts` (`buildDxf`, `buildStl`, `dxfLine`, `dxfArc`, triangle helpers; uses `stair3d.ts`),
  `src/engineering/fileExport.ts`, and the export buttons in `src/components/stairs/ProductionTools.tsx`.

## Data & API Contracts
- `domain/production/cad/{dxf,stl}.ts` (pure):
  - `buildDxf(doc) -> string`: ASCII DXF, `LINE`/`ARC` entities on named layers.
  - `buildStl(doc) -> string`: ASCII STL, as in legacy.
- Inputs come only from `layout3d.ts` (`buildStair3DLayout`, `buildLadder3DLayout`, `buildSpiralStringerPath`).
- Export via `services/exportService.saveFile(name, 'dxf'|'stl', data)`.

## Edge Cases & Rules
- Native units: DXF/STL coordinates are in project units (imperial inches, metric mm). Feet are converted with
  12 or 304.8 (`nativePerFoot`).
- DXF numbers are written with ≤ 4 decimals and `Number()`-normalized (no `-0`, no trailing zeros). The z group is 0 for 2D.
- Spiral stringers export as arcs (DXF) and as tessellated segments (STL) following `buildSpiralStringerPath`.
- STL: closed meshes per part with outward normals and no degenerate (zero-area) triangles.
- The geometry must match the 3D viewport and the shop sheet (same layout source).
- Filenames are stable defaults (e.g. `<project>-stair.dxf`). A cancelled dialog returns null.

## Rebuild Checklist
- [ ] Step 1: port DXF and STL builders as pure modules on top of `layout3d.ts`.
- [ ] Step 2: wire `exportService.saveFile` for dxf/stl (MIME map shared with CSV/SVG/PDF).
- [ ] Step 3: export buttons in `features/production/ExportsCard.tsx`.
- [ ] Step 4: port `cadExports.test.ts`; DXF parse smoke test (entity count per style); STL degenerate-triangle and normal tests.
