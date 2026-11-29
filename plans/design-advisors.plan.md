# Feature: Structural & Sourcing Advisors

## Goal & Current Behavior
- Short advisory bullet lists (structural considerations, cost and sourcing tips) from AI when a model is selected, with
  deterministic offline advice otherwise.
- Legacy: `src/engineering/designAdvisors.ts` (`requestStructuralAdvice`, `requestCostSourcingAdvice`, `parseAdvice`,
  offline advice builders), and the advisor section of `src/components/stairs/ProductionTools.tsx`.

## Data & API Contracts
- `AdvisorResult { source: 'local-model'|'offline', advice: string[], disclaimer }`.
- AI JSON shape: `{ advice: string[] }`.
- `domain/production/advisors.ts` (offline advice + `sanitizeAdvice`). `services/advisorService.ts`:
  - `structural(doc, model?) -> AdvisorResult`
  - `costSourcing(doc, lines, model?) -> AdvisorResult`
- Context sent to the AI: projectType, units, material lines (item, material, quantity, unit, cutLength, stockProfile), and the
  deterministic cost range. Never send raw free text from other projects.

## Edge Cases & Rules
- No model selected → offline advice immediately (no AI call).
- AI advice sanitization: must be a string array. Trim, collapse whitespace, cut each item to 300 chars, drop empties, keep at most 8.
  An invalid shape gives "The local model returned an invalid advisor response." and falls back to offline advice.
- Fixed disclaimer, always shown: "Advisory only; not a structural design, stamped calculation, code approval, quote, or purchasing recommendation."
- Offline ladder advice cites the calculated reach `ladderRequiredLength` in project units. Offline cost advice embeds
  the `$low–$high USD` range from `materials-and-cuts`.
- The AI must not produce numbers that contradict the deterministic metrics. Advice is plain text only.

## Rebuild Checklist
- [ ] Step 1: port offline advice builders + sanitizer as pure functions; zod schema.
- [ ] Step 2: advisor service with fallback and `ai_log` on validation failure.
- [ ] Step 3: `features/production/AdvisorsCard.tsx` (two tabs, source badge, disclaimer, regenerate).
- [ ] Step 4: port `designAdvisors.test.ts`; sanitizer limits (300 chars, 8 items); fallback on invalid JSON.
