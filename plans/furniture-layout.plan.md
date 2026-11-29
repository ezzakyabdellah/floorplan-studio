# Feature: Furniture Layout

## Goal & Current Behavior
- Manual furniture placement from a catalog, plus automatic furnishing: AI suggestions validated by local geometry, with a
  geometry-only fallback. A global furniture scale factor applies.
- Legacy: `src/data/furnitureCatalog.ts`, `src/services/furniturePlanner.ts` (`inferFurnitureRooms`,
  `validateFurnitureSuggestions`, `suggestFurnitureLayout`), `src/services/furnitureAiService.ts`
  (`suggestFurnitureWithLocalAI`, `generateFurnitureLayoutWithAI`), `src/utils/furnitureScale.ts`,
  the furnish action in `src/components/layout/AppShell.tsx`, and `src/components/ui/LocalAiAssistant.tsx`.

## Data & API Contracts
- `FurnitureKind` = `bed|nightstand|wardrobe|sofa|coffee-table|media-console|desk|desk-chair|dining-table|chair`.
  `FurnitureSource` = `gemini|local-llm|geometry`.
- `RoomGuess { id, label, kind: bedroom|living|office|dining|circulation, minX..maxY, centerX, centerY, area, confidence, doorCount }`.
- `FurniturePlan { rooms[], furniture[], cellSize }`.
- `FurnitureAssistanceResult { plan, mode: gemini|local-llm|geometry, model?, note }`.
- Domain `domain/furniture/{catalog,roomInference,placementValidator,geometryPlanner,scale}.ts`.
  Service `services/furnitureService.ts` uses `aiClient.generateJson` (operation `furniture-layout`).
- Persisted in `FloorPlanDoc.furniture` and `furnitureScaleFactor`, plus the setting `floorplan.furnitureScaleFactor`.

## Edge Cases & Rules
- Manual add: size = catalog size × `getFurnitureScaleFromWalls(walls)` × scaleFactor. Then
  `source=geometry`, `roomLabel='Manual placement'`, `roomId=0`, `confidence=1`, `rotation=0`.
- Wall scale = median positive wall height / 8, clamped to [0.5, 1.5] (1 if there are no walls).
- The scale factor is clamped to [0.1, 3] (non-finite → 1). Changing it rescales existing furniture by `next/prev`.
- AI unavailable (offline or no models) → geometry plan, with the note "Gemini is not configured…" or "Ollama is offline…".
- AI error or unsafe output → geometry plan, with a note that includes the error message. The action never throws to the UI.
- Validation of AI suggestions (all must hold):
  - Process at most 80 suggestions. The room must exist and not be `circulation`.
  - The item must fit inside the room bounds with a clearance of `cellSize*0.4`, and its sampled cells must belong to the room.
  - Height is capped at min(12, max wall height). Door targets must stay clear.
- Final furniture is rescaled to the walls (`scaleFurnitureToWalls`). The success note format is
  "`<Provider> <model> suggested N placements; room, wall, and door clearances were checked locally.`"

## Rebuild Checklist
- [ ] Step 1: catalog + kinds + zod for the AI response; port planner/validator as pure modules with an injected id generator.
- [ ] Step 2: `furnitureService.furnish(doc, opts) -> Result<FurnitureAssistanceResult>` with the fallback chain.
- [ ] Step 3: catalog palette (drag/drop), furnish button with progress + cancel, scale-factor slider, furniture inspector.
- [ ] Step 4: port `furnitureScale.test.ts`; validator tests (out-of-room, circulation, door block, >80); service fallback tests with a mocked aiClient.
