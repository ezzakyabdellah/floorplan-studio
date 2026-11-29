# Feature: Stair & Ladder Calculator

## Goal & Current Behavior
- A parametric staircase (straight / L / U / spiral) and ladder (extension / single / step) designer with deterministic geometry,
  unit systems, and a ramp-slope helper.
- Legacy: `src/engineering/types.ts`, `src/engineering/units.ts`, `src/engineering/stairCalculations.ts`,
  `src/engineering/ladderCalculations.ts`, `src/engineering/railingCalculations.ts`, `src/engineering/rampCalculations.ts`,
  `src/engineering/projectCalculations.ts`, `src/engineering/projectStore.ts` (normalizers, unit conversion, `withMetrics`),
  `src/components/stairs/StairLadderStudio.tsx`.

## Data & API Contracts
- `StairDoc { projectType: staircase|ladder, units: imperial|metric, displayUnit: in|mm|cm|m, stairParams, ladderParams }`.
- `StairParameters`: `style`, `totalRise`, `totalRun`, `width`, `landingLength`, `spiralRadius`, `spiralTurns`,
  `railingRunOverride|null`, `treadThickness`, `riserThickness`, `nosing`, `headroomCeilingHeight`,
  `headroomClearance|null`, `balusterSpacingMax`, `balusterThickness`.
- `LadderParameters { workingHeight, ladderType, surfaceType: concrete|wood|soil|other }`.
  `CalculatedMetrics` is the legacy shape and always derived.
- `domain/stairs/{units,stairGeometry,ladderGeometry,railing,ramp,metrics,normalize}.ts`. Store `state/stairStore.ts`:
  `updateDesignParameters(patch) -> Result`, `setUnits`, `setDisplayUnit`, `load(doc) -> Result`, `reset()`. Autosave via `projectService`.

## Edge Cases & Rules
- Storage: imperial → inches, metric → mm. Display unit is view-only. A displayUnit patch of `in` implies imperial, any other implies metric.
- Unit switch converts every length field. `balusterSpacingMax` resets to 4 in / 100 mm.
- Stair normalize (RangeError messages are user-facing):
  - Every length is finite. Every length is > 0, except headroomClearance ≥ 0. headroomClearance and railingRunOverride may be null.
  - Max length is 100,000 in or 2,540,000 mm. Lengths are rounded via `roundLength`.
  - Style is in the enum. spiralTurns in (0, 4], rounded to 3 decimals.
  - L/U: landingLength ≥ width. A violation throws if the patch set landingLength, otherwise landingLength is raised to width.
  - Spiral: spiralRadius > width/2.
- Ladder normalize: workingHeight > 0 and rounded. ladderType and surfaceType must be in their enums.
- Stair geometry:
  - stepCount = max(1, ceil(riseIn / 7.75 − ε)). treadCount = max(1, stepCount − 1).
  - Walking run is `2π·r·turns` for spiral, else totalRun.
  - stringer = hypot(rise, run). pitch = atan2(rise, run). plumb = pitch. level = 90 − pitch (2 dp).
- Ladder: setback = ceil(height/4), or 0 for step. angle = atan2. Roof extension is 36 in unless step.
  requiredLength = hypot(height + ext, setback). Overlap only for extension. sections = 2 for extension, else 1.
- Ramp: ADA max 1:12. Inputs from degrees (< 90), ratio (run > 0), or grade. All non-negative.
- Defaults (imperial in): rise 108, run 132, width 36, landing 36, spiral r 36 / 1 turn, tread 1.5, riser 0.75, nosing 1,
  ceiling 96, headroom 80, baluster max 4, baluster 1.5. Ladder default: working height 144, extension, concrete.
- `codeCompliant` comes from `building-code-audit` (fail == 0 && warning == 0). Metrics are recomputed on every change and load.

## Rebuild Checklist
- [ ] Step 1: types + zod `StairDoc`; port units/geometry/railing/ramp as pure modules.
- [ ] Step 2: normalizers + `stairStore` (Result-returning actions, autosave); metrics composition hook point for the audit.
- [ ] Step 3: `features/stair-studio/{StairStudio,ParamsForm,LengthField,MetricsPanel,RampHelper}.tsx`.
- [ ] Step 4: port `stairCalculations`, `ladderCalculations`, `railingCalculations`, `rampCalculations`, `units`, and `projectStore` tests unchanged; all must pass.
