# Feature: Building Code Audit

## Goal & Current Behavior
- A deterministic, informational code audit of the stair or ladder design with citations. It feeds `calculatedMetrics.codeCompliant`.
- Legacy: `src/engineering/buildingCodeAudit.ts` (`runBuildingCodeAudit`, `maxRiserHeight`, `BUILDING_CODE_DISCLAIMER`),
  `src/engineering/railingCalculations.ts` (`maximumGuardOpening`, `calculateBalusterSpacing`), `withMetrics` in
  `src/engineering/projectStore.ts`, and the audit display in `src/components/stairs/StairLadderStudio.tsx`.

## Data & API Contracts
- `AuditFinding { id, status: pass|warning|fail, title, detail, citation }`.
- `AuditReport { findings[], passCount, warningCount, failCount, allPassing, disclaimer }`.
- `domain/stairs/audit.ts`: `runBuildingCodeAudit(StairDoc) -> AuditReport` (pure). `metrics.ts` uses it for `codeCompliant`.
- UI `features/stair-studio/AuditPanel.tsx`. Also invoked by the copilot tool `auditBuildingCode`.

## Edge Cases & Rules
- Staircase findings, in order:
  - `stair-riser`: pass if exact unit rise is within [4, 7.75] in. Cites IRC R311.7.5.1.
  - `stair-tread`: pass if exact unit run ≥ 10 in. Cites R311.7.5.2.
  - `baluster-opening`: clear gap ≤ max guard opening, using spacing min(balusterSpacingMax, maxOpening). Cites R312.1.3.
  - `stair-headroom`: `warning` "Headroom not measured" if headroomClearance is null, else pass if ≥ 80 in. Cites R311.7.2.
    Ceiling height alone never establishes headroom.
  - `stair-layout-scope`: an extra `warning` for spiral. Cites R311.7.10.
- Ladder findings:
  - Step ladder: `ladder-setback` always passes, with the self-supporting text.
  - Otherwise: `ladder-setback` passes if |angle − 75.5°| ≤ 2, else warning. Cites OSHA 1926.1053(b)(5)(i).
  - `ladder-roof-extension`: pass for step or if extension ≥ 36 in, else fail. Cites 1926.1053(b)(6).
  - `ladder-overlap` (extension only): warning if beyond the table range, else pass. Cites ANSI A14.2.
- Comparisons use exact (unrounded) values. The display uses `formatLength(value, units, displayUnit)`.
- `allPassing = fail == 0 && warning == 0`. The disclaimer text is fixed and always shown.
- Citation strings are a compliance-sensitive contract. Change them only deliberately and with tests updated.

## Rebuild Checklist
- [ ] Step 1: port types + audit verbatim into `domain/stairs/audit.ts`.
- [ ] Step 2: wire into `metrics.ts` / `stairStore` (`codeCompliant`), expose `auditBuildingCode()` on the store.
- [ ] Step 3: AuditPanel with pass/warn/fail grouping, citations, disclaimer.
- [ ] Step 4: table-driven tests for each finding boundary (7.75 in, 10 in, 80 in, 75.5±2°, 36 in) in both unit systems; snapshot of citations.
