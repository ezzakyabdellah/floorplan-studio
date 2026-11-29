# Rebuild Plan — Index

Target architecture: [../ARCHITECTURE.md](../ARCHITECTURE.md). Decisions confirmed:
- Tauri 2 with a thin Rust core. Domain logic stays in pure TS.
- SQLite is accessed only through Rust.
- Gemini and Ollama are proxied through Rust, with the Gemini key in the OS keyring.

## Build Sequence (dependency-ordered)
| # | Plan | Depends on | Area |
|---|---|---|---|
| 1 | [platform-foundation](platform-foundation.plan.md) | — | core |
| 2 | [settings-and-secrets](settings-and-secrets.plan.md) | 1 | core |
| 3 | [project-library](project-library.plan.md) | 1, 2 | core |
| 4 | [ai-gateway](ai-gateway.plan.md) | 1, 2 | core |
| 5 | [floorplan-editor](floorplan-editor.plan.md) | 3 | floor plan |
| 6 | [floorplan-3d-view](floorplan-3d-view.plan.md) | 5 | floor plan |
| 7 | [floorplan-compliance](floorplan-compliance.plan.md) | 5 | floor plan |
| 8 | [furniture-layout](furniture-layout.plan.md) | 4, 5 | floor plan |
| 9 | [image-import-vision](image-import-vision.plan.md) | 5 | floor plan |
| 10 | [floorplan-generation](floorplan-generation.plan.md) | 4, 5 | floor plan |
| 11 | [floorplan-assistant](floorplan-assistant.plan.md) | 4, 7, 8, 10 | floor plan |
| 12 | [stair-calculator](stair-calculator.plan.md) | 3 | stairs |
| 13 | [building-code-audit](building-code-audit.plan.md) | 12 | stairs |
| 14 | [stair-3d-viewport](stair-3d-viewport.plan.md) | 12 | stairs |
| 15 | [design-copilot](design-copilot.plan.md) | 4, 12, 13 | stairs |
| 16 | [materials-and-cuts](materials-and-cuts.plan.md) | 12 | production |
| 17 | [shop-drawings](shop-drawings.plan.md) | 4, 12, 13 | production |
| 18 | [design-advisors](design-advisors.plan.md) | 4, 16 | production |
| 19 | [cad-export](cad-export.plan.md) | 14 | production |
| 20 | [safety-inspection](safety-inspection.plan.md) | 3, 12 | production |

The floor-plan track (5–11) and the stairs track (12–20) are independent after step 4, so they can run in parallel.
Step 13 must land before stair metrics report `codeCompliant` (step 12 leaves a hook).

## Cross-Cutting Migration (from legacy, run once at first launch, idempotent)
| Legacy source | Target | Plan |
|---|---|---|
| `<app_config_dir>/.env` `GEMINI_API_KEY` | OS keyring | settings-and-secrets |
| `<app_config_dir>/.env` `GEMINI_MODEL`, `GEMINI_FAST_MODEL` | `settings` | settings-and-secrets |
| localStorage `floorplan-studio:{display-unit,show-furniture,scene-environment,furniture-scale-factor,ai-provider}` | `settings` | settings-and-secrets |
| localStorage `floorplan-studio-stair-projects-v1` | `projects` + `revisions` (kind `stair`) | project-library |
| localStorage `floorplan-studio-safety-inspections-v1` | `inspections` (unlinked) | safety-inspection |
| `AppLocalData/ai-logs/ai-log.jsonl`, localStorage `floorplan-studio:ai-log` | `ai_log` (newest 5000) | ai-gateway |
| Scene `*.json` files (`SceneFile` v1) | import → `projects` (kind `floorplan`); export format unchanged | project-library |

## Definition of Done (every plan)
- [ ] All legacy tests for the ported modules pass unchanged, or are updated with a written reason.
- [ ] No layer-boundary lint violations; `domain/` has no React/Tauri/DOM imports.
- [ ] `npm run build`, `npm test`, `cargo test`, and the coverage/duplication workflows are green.
- [ ] User-facing error strings listed under "Edge Cases & Rules" are preserved verbatim.

## Legacy Notes
- `src/services/planOverlayValidation.ts` is test-only (no production import). Rebuild it as a test helper (image-import-vision).
- Monolith components to split: `Canvas2D.tsx` (1.3k), `Stair3DViewport.tsx` (1.3k), `AppShell.tsx` (1.1k),
  `LocalAiAssistant.tsx` (1.1k), `ProductionTools.tsx` (0.75k).
- Duplicate types to unify: `PlanMeta` (in `visionModelService.ts` and `planOverlayValidation.ts`); `createId` (in 3 files) → `domain/shared/ids.ts`.
