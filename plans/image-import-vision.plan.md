# Feature: Image Import (On-Device Vision)

## Goal & Current Behavior
- Convert a raster floor-plan image to walls/openings on-device: ONNX segmentation first, heuristic vectorizer as fallback.
  No upload.
- Legacy: `src/services/visionModelService.ts` (2.7k lines: presets, letterbox, tensor prep, segmentation → masks → segments →
  plan, sanitize, `extractVectorsFromImage`), `src/utils/imageToVector.ts` (heuristic vectorizer, `renderBlueprintPreview`),
  `src/services/visionDebug.ts`, `src/components/ui/ImageImporter.tsx`, `docs/extraction-pipeline.md`,
  `docs/onnx-pipeline-walkthrough.md`, `docs/model-benchmark.md`, `public/models/floorplan-layout.onnx`, `scripts/export-*.py`.
- `src/services/planOverlayValidation.ts` is referenced only by tests. Rebuild it as a test-only helper under `domain/vision/__testing__/`.

## Data & API Contracts
- `ImageVectorOptions { threshold, contrast, invert, feetPer100Pixels, minSegmentPixels?, minComponentPixels?, maxDimension? }`.
- `VisionExtractionResult = VectorizedPlan & { source: 'onnx'|'heuristic', modelUrl, inferenceMs, fallbackReason? }`, where
  `VectorizedPlan { walls, openings, pixelWidth, pixelHeight, worldWidth, worldHeight, segmentCount, openingCount }`.
- Model presets `current` (640, letterbox, unit norm, pad 114, classes 1 wall / 2 door / 3 window), `yytsi` (512, imagenet),
  and `openbim` (512, stretch, classes 2 window / 3 door). Selected by `VITE_FLOORPLAN_MODEL`, with URL override `VITE_FLOORPLAN_ONNX_MODEL`.
- Split:
  - `domain/vision/*`: pure tensor math, mask/segment/plan builders, heuristic core on `ImageData`-like input.
  - `infra/onnx/session.ts`: ORT session cache.
  - `infra/files/imageLoader.ts`: File → pixels.
  - `services/visionService.ts`: `extractVectorsFromImage`.
- Output goes into `floorPlanStore.importPlan(walls, openings, { replace, name })`. The name defaults to the file name without its extension,
  or `Blueprint Import`.

## Edge Cases & Rules
- `preferHeuristic` → skip ONNX. Model unavailable or inference error → heuristic with `fallbackReason`, unless
  `allowFallback=false` (then throw). AbortError always propagates and never falls back.
- Post-processing thresholds (keep exactly): segmentation confidence margin 0.5, min wall thickness 0.1 ft,
  max parallel wall gap 1.5 ft, min parallel overlap 0.35, min wall component ratio 0.00005,
  min opening component ratio 0.000075. Openings require a nearby wall.
- UI defaults: threshold 115, feetPer100Pixels 10, engine `vision`, replace=true. Scale input is shown in the display unit and stored in feet.
- Inference runs off the main thread (Web Worker) and is cancellable. Large images are downscaled via `maxDimension`.
- CSP needs `'wasm-unsafe-eval'`. The model is served from `self`. The release bundles the ONNX file (see `release.yml`).

## Rebuild Checklist
- [ ] Step 1: split `visionModelService.ts` into pure `domain/vision/{preprocess,segmentation,segments,planBuilder,sanitize,heuristic}.ts`.
- [ ] Step 2: `infra/onnx` worker + session cache; `visionService` with the fallback/abort rules; debug event stream.
- [ ] Step 3: `features/image-import/ImageImporter.tsx` (preview, engine toggle, sliders, replace/merge, progress, cancel).
- [ ] Step 4: port `visionModelService.test.ts`, `*.onnx.test.ts`, and the benchmark (`npm run test:onnx`); fallback/abort tests; sample images `src/samples/plan0{1,2}.jpeg`.
