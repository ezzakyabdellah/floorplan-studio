# Feature: Stair Design Copilot

## Goal & Current Behavior
- A natural-language parameter copilot for the stair studio. The AI (or an offline regex parser) emits a tool call that only sets
  parameters or triggers the audit. All math stays deterministic.
- Legacy: `src/engineering/designCopilot.ts` (`DESIGN_TOOL_SCHEMAS`, `parseOfflineDesignRequest`, `requestDesignToolCall`,
  `formatDesignPatchSummary`, `runOfflineDesignRequest`), and the copilot panel in `src/components/stairs/StairLadderStudio.tsx`.

## Data & API Contracts
- Tools:
  - `updateDesignParameters(ProjectParametersPatch)`. Allowed stair keys: style, totalRise, totalRun, width, landingLength,
    spiralRadius, spiralTurns, railingRunOverride, headroomCeilingHeight, headroomClearance, balusterSpacingMax.
    Ladder keys: workingHeight, ladderType, surfaceType. Also projectType and units. `additionalProperties:false` everywhere.
  - `auditBuildingCode({})`.
- `CopilotResult { response, patch?, audit?, source: 'local-model'|'offline-parser' }`.
- `domain/stairs/copilotParser.ts` (pure offline parser + summary formatter). `services/designCopilotService.ts`
  (operation `stairs-design-copilot`). The patch is applied via `stairStore.updateDesignParameters`.

## Edge Cases & Rules
- The prompt states that the model must not calculate geometry, safety, compliance, angles, or dimensions, and may include only values that are explicit
  or unambiguous. All dimensions are expressed in the selected output unit (`in` for imperial, `mm` for metric).
- Offline parser:
  - Dimensions: mixed fractions (`3 1/2`), fractions, and decimals, with units mm/cm/m/in/ft/`'`.
  - Converts to project units. Target is inferred by the nearest label (working height, headroom/clearance, baluster, width,
    landing, spiral radius, railing run, run/length/hallway, ceiling height, rise/height).
- If the AI fails or returns invalid JSON, fall back to the offline parser. If the offline parse is empty, give a helpful message.
  Never apply a partial invalid patch.
- Every patch goes through the stair normalizer. A normalizer RangeError is shown to the user and the state stays unchanged.
- The response summary lists the changed fields with formatted lengths. The audit result renders via AuditPanel.
- Validation failures are logged via `ai_log` (`outcome=error`).

## Rebuild Checklist
- [ ] Step 1: zod schemas for the tool calls (mirroring the JSON schemas); port the offline parser + formatter.
- [ ] Step 2: copilot service: AI tool call → zod → normalizer; offline fallback; audit tool path.
- [ ] Step 3: copilot chat panel in stair studio (streaming, cancel, applied-patch chips, undo last patch).
- [ ] Step 4: port `designCopilot.test.ts`; parser fixtures (fractions, metres, ambiguous labels); invalid AI JSON → offline fallback test.
