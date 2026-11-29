# Feature: Bill of Materials, Cut Optimizer & Cost Estimate

## Goal & Current Behavior
- Derive a material manifest from the stair/ladder design, optimize stock cuts with saw kerf, export CSVs, and show an
  illustrative cost range.
- Legacy: `src/engineering/billOfMaterials.ts` (`buildMaterialManifest`, `materialManifestCsv`, `materialCutDemands`,
  `defaultSawKerf`), `src/engineering/cutOptimizer.ts` (`optimizeCutList`, `cutOptimizationCsv`),
  `estimateIllustrativeMaterialCost` in `src/engineering/designAdvisors.ts`, `src/engineering/fileExport.ts`
  (`saveEngineeringFile`), and the BOM/cuts sections of `src/components/stairs/ProductionTools.tsx`.

## Data & API Contracts
- `MaterialLine { id, item, material, quantity, unit: pcs|each|set, cutLength|null, stockProfile|null, detail }`.
- `CutOptimization { kerf, groups: CutGroup[], totalStock, totalCut, totalWaste, totalWastePercent, assumptions[] }`, where
  `CutGroup { id, material, stockProfile, patterns: CutPattern[], stockUsed, cutLengthUsed, offcutWaste, wastePercent }` and
  `CutPattern { stockLength, cuts[{label,length}], kerfWaste, offcut }`.
- `CostEstimate { currency: 'USD', low, high, assumptions[] }`.
- `domain/production/{bom,cutOptimizer,costEstimate,csv}.ts` (pure). Export via `services/exportService.saveFile(name, 'csv', text)`.

## Edge Cases & Rules
- Stringers: 2 for straight/spiral. 4 for L/U, split with first risers ceil(steps/2), first treads ceil(treads/2), and run/rise
  apportioned. Lengths come from `roundLength(hypot(run, rise))`.
- Cut demands are grouped by `stockProfile:material`. Kerf comes from `defaultSawKerf(units)`. Stock lengths are per unit system.
- A cut longer than every stock length must be reported (not silently dropped).
- The optimizer is deterministic: the same input gives the same pattern order.
- CSV: RFC 4180 quoting. The header row is stable. Numbers are in project units with the unit in the header.
- Cost: low/high = Σ unit price range × quantity, rounded. The three fixed assumption strings are shown verbatim.
  The figure is labeled "illustrative planning range" and never presented as a quote.
- Recompute on every doc change (memoized).

## Rebuild Checklist
- [ ] Step 1: port the BOM, cut optimizer, and cost estimate as pure modules; CSV helpers.
- [ ] Step 2: memoized selectors on `stairStore`; `exportService.saveFile` (shared with shop drawings).
- [ ] Step 3: `features/production/{MaterialsTable,CutPlan,CostCard}.tsx` with CSV export buttons.
- [ ] Step 4: port `billOfMaterials.test.ts`, `cutOptimizer.test.ts`; oversize-cut test; CSV quoting test.
