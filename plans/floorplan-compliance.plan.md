# Feature: Floor Plan Compliance Checks

## Goal & Current Behavior
- Deterministic live rule checks (door egress width, wall connectivity) shown in a side panel that highlights the related elements.
- Legacy: `src/utils/spatialRules.ts` (`runComplianceChecks`), `src/components/ui/CompliancePanel.tsx`, used by
  `src/components/layout/AppShell.tsx` and `src/services/planContext.ts`.

## Data & API Contracts
- `ComplianceCheck { id, rule: 'egress'|'connectivity', title, status: 'pass'|'warning'|'fail', detail, relatedId? }`.
- `ComplianceReport { checks[], passCount, failCount, warningCount, allPassing }`.
- `domain/floorplan/compliance.ts`: `runComplianceChecks(walls, openings) -> ComplianceReport` (pure, no persistence).
- UI `features/compliance/CompliancePanel.tsx`. Clicking a check selects `relatedId` in the editor.

## Edge Cases & Rules
- Egress:
  - No doors → one `warning` (`egress-none`).
  - Every door with `width*12 >= 32` in → one `pass` (`egress-pass`) with the door count.
  - Otherwise, one `fail` per narrow door (`egress-<doorId>`) naming `Wall N` (1-based wall index) and the width to 1 decimal.
- Connectivity: tolerance 0.25 ft.
  - An endpoint is connected if it lies within the tolerance of another wall's endpoint or segment.
  - A wall is isolated only if neither endpoint is connected. Each isolated wall gives one `fail` (`connectivity-<wallId>`).
  - No walls → `warning` (`connectivity-none`). Otherwise `pass` (`connectivity-pass`).
- Check order: egress checks, then connectivity. `allPassing = fail == 0 && warning == 0`.
- Detail strings are user-facing and also fed to AI context; keep the wording stable.
- Recompute on every doc change (memoized by doc identity). Must stay O(n²) or better for ≤ 500 walls.

## Rebuild Checklist
- [ ] Step 1: types + `compliance.ts` ported verbatim (pure).
- [ ] Step 2: memoized selector `selectCompliance` in `floorPlanStore`.
- [ ] Step 3: CompliancePanel with counts, status icons, and click-to-select; panel exclusivity with the AI panel.
- [ ] Step 4: table-driven tests: no doors, narrow door, isolated wall, T-junction counts as connected, empty plan.
