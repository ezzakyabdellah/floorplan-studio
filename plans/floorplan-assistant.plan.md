# Feature: Floor Plan AI Assistant

## Goal & Current Behavior
- A side panel that hosts AI interactions for the floor plan: free-form Q&A, AI compliance audit, generate (see
  `floorplan-generation`), furnish (see `furniture-layout`), provider picker, and AI log access.
- Legacy: `src/components/ui/LocalAiAssistant.tsx` (1k lines), `src/services/planAiService.ts` (`analyzeComplianceWithAI`,
  `askPlanQuestionWithAI`), `src/services/planContext.ts` (`buildPlanContext`, `buildSystemPrompt`).

## Data & API Contracts
- `services/planAssistantService.ts`:
  - `askQuestion(question, doc, opts) -> Result<string>` (operation `floorplan-question`)
  - `auditWithAi(doc, opts) -> Result<string>` (operation `floorplan-compliance-audit`)
- `domain/floorplan/planContext.ts` (pure): `buildPlanContext(walls, openings) -> string`, `buildSystemPrompt() -> string`.
- Chat history is in memory only (`state/assistantStore.ts`): `{ id, role: user|assistant|system, text, status, provider, model }[]`.
- Uses `aiClient.generateText` with streaming `onChunk`, cancel, and the timeout prompt.

## Edge Cases & Rules
- An empty question rejects with "Ask a question about the floor plan first."
- Context: at most 120 walls (`W#` with coordinates, length, thickness, height in ft) and at most 80 openings (`O#` type, wall index,
  clear width in inches, % position). It includes the deterministic compliance results first and states "Units are feet."
- Audit prompt: "Return 4 to 7 prioritized findings. End with one short recommended next step."
- The deterministic compliance panel is the source of truth. AI audit text is advisory and labeled as such.
- AI output is rendered as plain text (`whitespace-pre-wrap`), never as HTML or Markdown.
- Panel exclusivity with the compliance panel (see `floorplan-editor`).
- Provider errors render as messages derived from `AppError.code` (e.g. RATE_LIMITED shows a retry-after countdown, NOT_CONFIGURED links to settings).
- "Open AI log" / "Export AI log" call `ai_log_*` (see `ai-gateway`).

## Rebuild Checklist
- [ ] Step 1: port `planContext.ts` (pure) + message types.
- [ ] Step 2: `planAssistantService` (question/audit) on `aiClient`; error→message mapper shared with other AI panels.
- [ ] Step 3: `features/ai-assistant/{AssistantPanel,ChatTab,GenerateTab,FurnishTab,ProviderPicker}.tsx`, split from the legacy monolith.
- [ ] Step 4: context-builder snapshot tests (truncation at 120/80); service tests with a fake aiClient; cancel/timeout UI test.
