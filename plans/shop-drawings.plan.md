# Feature: Shop Drawings & Workshop Notes

## Goal & Current Behavior
- A printable stair/ladder shop sheet (dimensioned drawing, metrics, notes), exported as SVG or PDF. Assembly and cutting notes come
  from AI when available, with a deterministic default.
- Legacy: `src/engineering/shopSheet.ts` (`createShopSheetDocument`, `renderShopSheetSvg`, `buildShopSheetPdf`,
  `defaultWorkshopNotes`), `src/engineering/shopSheetExport.ts` (`saveShopSheet`), `src/engineering/workshopNotes.ts`
  (`generateWorkshopNotes`), `src/components/stairs/WorkshopDrawings.tsx`, `docs/screenshots/07-shop-drawings.png`.

## Data & API Contracts
- `SheetCommand` (rect/line/text/path… drawing primitives). `ShopSheetDocument { width: 1400, height: 1180, commands[] }`.
- `WorkshopNotes { assemblyNotes: string[], cuttingInstructions: string[] }`.
- `domain/production/shopSheet/{document,svg,pdf,defaultNotes}.ts` (pure). `svg` returns a string and `pdf` returns a `Uint8Array`.
- `services/workshopNotesService.ts` (operation `workshop-assembly-notes`). `services/exportService.saveFile(name, ext, data)`.
- Formats: `svg | pdf`. The PDF is one A3 landscape page (1191×842 pt) with Helvetica/Helvetica-Bold, scaled and centered.

## Edge Cases & Rules
- Header: `STAIR & LADDER SHOP SHEET` and `<UNITS> · <TYPE> · REV 1`. Ink `#17212b`, muted `#475569`, accent `#0e7490`.
- All SVG/PDF text is XML/PDF-escaped. The SVG is the only `innerHTML` in the app.
- AI notes safety boundary:
  - The model must not calculate dimensions, angles, quantities, capacities, or compliance, and must not cite codes or claim adequacy.
  - Numbers in the output must match a supplied parameter or metric (≤ 3 dp rounding). Otherwise reject and fall back.
- Invalid or malformed AI notes → log `workshop-notes-output-validation` and keep `defaultWorkshopNotes(doc)`.
- The stringer hypotenuse is a reference only, never presented as a stock blank length.
- Drawings derive only from `calculateStairGeometry` / ladder geometry and current metrics.
- A cancelled save dialog returns null (not an error). The browser fallback downloads the blob.

## Rebuild Checklist
- [ ] Step 1: port the command model, SVG renderer, and PDF writer as pure modules; default notes.
- [ ] Step 2: notes service with zod + numeric-provenance validator; export service.
- [ ] Step 3: `features/production/WorkshopDrawings.tsx` (preview, regenerate notes, export SVG/PDF).
- [ ] Step 4: port `shopSheet.test.ts`, `workshopNotes.test.ts`; PDF structure test (xref offsets valid); escaping test; invented-number rejection test.
