# FloorPlan Studio — Target Architecture

Local-first Tauri 2 desktop app. Single local user, no accounts, no server. Rust owns persistence,
secrets, and all network I/O. TypeScript owns deterministic domain logic and UI.

## Tech Stack
| Layer | Choice |
|---|---|
| Shell | Tauri 2 (`dialog`, `fs`, `opener` plugins; `http` plugin removed: network goes through Rust) |
| Frontend | React 19, TypeScript 6 (strict), Vite 6, Tailwind 4, lucide-react, clsx + tailwind-merge |
| State | Zustand 5 (one store per working document + one UI store) |
| 3D | three, @react-three/fiber, @react-three/drei |
| Vision | onnxruntime-web (WASM) with model `public/models/floorplan-layout.onnx` |
| Validation | zod at every trust boundary (IPC responses, files, AI JSON, legacy data) |
| Backend | Rust: rusqlite (bundled) + rusqlite_migration, keyring, reqwest (rustls, stream), tokio, serde, thiserror, uuid, ts-rs |
| AI | Gemini REST (`generativelanguage.googleapis.com`) and Ollama (`127.0.0.1:11434`), both called from Rust |
| Tests | vitest (+ `vitest.onnx.config.ts` for model tests), `cargo test`, coverage gates in CI |

## Folder Structure
```
src/
  app/            App root, screen router (home | floorplan | stairs), error boundary, providers
  domain/         PURE TS: no React, Tauri, DOM, fetch, or storage. Deterministic, 100% unit-tested.
    shared/       Result, DomainError, ids, number guards
    floorplan/    Wall/Opening/Furniture types, geometry, snapping, units, spatial rules, furniture scale
    layout/       semantic floor-plan schema, layout solver, layout critique
    furniture/    catalog, room inference, placement validation, geometry planner
    vision/       tensor pre/post-processing, masks→segments→plan, heuristic vectorizer core
    stairs/       stair/ladder/railing/ramp calcs, units, metrics, building-code audit, inspection
    production/   BOM, cut optimizer, cost estimate, shop-sheet doc→SVG/PDF, DXF/STL, CSV
  services/       Use cases. Orchestrate domain + infra (AI flows, save/load, import, export).
  infra/          The only layer that touches the outside world
    ipc/          typed `invoke` wrappers, one file per Rust command module; zod-parses every response
    ipc/generated/  ts-rs DTO types generated from Rust (never hand-edited)
    files/        dialog open/save; browser-download fallback for `vite dev`
    onnx/         ORT session load/cache
  state/          Zustand stores; actions call domain (sync) or services (async)
  features/       React UI by feature: home, floorplan-editor, floorplan-3d, compliance,
                  ai-assistant, image-import, stair-studio, production, inspection, settings
  shared/ui/      presentational primitives (Button, Panel, NumberField, LengthField), cn()
src-tauri/src/
  lib.rs          builder: plugins, managed state, command registration only
  commands/       #[tauri::command] fns: deserialize → call service → map AppError. No SQL, no HTTP.
  services/       projects, revisions, inspections, settings, secrets, ai/{gemini,ollama,router}, ai_log, migration
  db/             connection, migrations/*.sql, repositories (the ONLY place with SQL)
  models/         serde DTOs (`rename_all = "camelCase"`, `#[derive(TS)]`)
  error.rs        AppError + ErrorCode
```

## Layer Boundaries & Dependency Rules
- `features → state, services, domain, shared`. Features never import `infra` or `@tauri-apps/*`.
- `state → domain, services`. Stores hold no I/O code; they call services for persistence.
- `services → domain, infra`. Every AI flow lives here: prompt build → call → zod parse → domain validate → fallback.
- `infra → domain types, shared`. Only `infra/` may import `@tauri-apps/*`, `onnxruntime-web`, or use `fetch`.
- `domain → domain/shared` only. No `Date.now()`/`Math.random()` inside calcs. Inject ids and clocks.
- Rust: `commands → services → db`. SQL only in `db/`. HTTP only in `services/ai/`. Secrets only in `services/secrets`.
- AI never computes geometry, compliance, quantities, or angles. It may only propose parameters or text,
  which deterministic domain code validates and computes from.
- Enforce with eslint `no-restricted-imports` per directory + a CI check.

## Shared Conventions
**Security / "auth" flow** (no user login):
- One least-privilege capability (`src-tauri/capabilities/default.json`): keep fs allow/deny lists for user files,
  drop the `http:*` permission, and keep `opener` limited to `ollama.com` and `github.com`.
- The Gemini key lives in the OS keyring (service `com.floorplan.studio`, account `gemini_api_key`). Rust reads it per request.
  It is never returned over IPC; the WebView only sees `{ geminiConfigured: boolean, source }`.
- Process env `GEMINI_API_KEY` overrides the keyring (dev/CI). CSP `connect-src` reduces to `ipc:` + `self`.
- AI output is rendered as plain text. The only `innerHTML` is the internally generated, XML-escaped shop-sheet SVG.

**Errors**: Rust returns `Result<T, AppError>`, serialized as
`{ "code": ErrorCode, "message": string, "retryAfterSeconds"?: number, "details"?: object }`.
`ErrorCode = VALIDATION | NOT_FOUND | CONFLICT | STORAGE | IO | CANCELLED | NOT_CONFIGURED | INVALID_MODEL |
RATE_LIMITED | CONTENT_BLOCKED | MODEL_NOT_FOUND | UPSTREAM_AUTH | UPSTREAM_UNAVAILABLE | TIMEOUT |
EMPTY_RESPONSE | UPSTREAM_ERROR`. `infra/ipc` turns failures into a TS `AppError` class.
Services and store actions return `Result<T> = { ok: true; value: T } | { ok: false; error: AppError }`.
Domain code throws `DomainError(code, message)`, and services convert it. `message` is user-facing.

**Validation**: zod schema per boundary type in the module that owns the type (`*.schema.ts`).
Legacy import is lenient (sanitize, clamp, skip bad rows). New writes are strict (reject).

**Units**: stored units never change, for backward compatibility. Floor-plan geometry is in **feet**.
Stair/ladder lengths are in **inches** (`imperial`) or **mm** (`metric`). Display units are view-only preferences.
Derived values (`calculatedMetrics`, audits) are never trusted from storage; recompute them on load.

**Naming**: files `camelCase.ts`, components `PascalCase.tsx`, tests co-located `*.test.ts`.
IPC commands `snake_case` `<noun>_<verb>` (e.g. `project_save`). DB tables plural `snake_case`, columns `snake_case`.
DTO fields `camelCase`. IDs are UUID v4 strings. Timestamps are ISO-8601 UTC strings. Settings keys are `area.name`.

**Async/AI**: long calls take `requestId`. Chunks stream over a Tauri `Channel<string>`, and `ai_cancel(requestId)` aborts.
Every AI output or error is logged via `ai_log`. A logging failure never fails the request.

## Core Database Entities (SQLite, `$APPLOCALDATA/floorplan-studio.db`, WAL, `foreign_keys=ON`)
```
projects     id PK, kind TEXT CHECK(kind IN ('floorplan','stair')), name TEXT NOT NULL,
             doc_json TEXT NOT NULL,            -- current working copy (FloorPlanDoc | StairDoc)
             doc_version INTEGER NOT NULL,      -- payload schema version (1)
             created_at, updated_at             -- updated_at = optimistic-concurrency token
revisions    id PK, project_id FK→projects ON DELETE CASCADE, label TEXT NOT NULL,
             doc_json, doc_version, saved_at    -- immutable snapshots
inspections  id PK, project_id FK→projects ON DELETE CASCADE NULL (NULL = unlinked legacy record),
             project_name, project_type, inspector, inspected_at,
             overall CHECK(overall IN ('pass','fail','incomplete')), items_json
settings     key PK, value_json                 -- validated per key in Rust
ai_log       id INTEGER PK, ts, operation, provider, model, outcome CHECK(outcome IN ('output','error')),
             output, error                      -- retention: newest 5000 rows
migrations   managed by rusqlite_migration (user_version)
```
Relationships: `projects 1─* revisions` and `projects 1─* inspections`. `settings` and `ai_log` are global.
Documents are stored as JSON because they are small, always loaded and saved whole, and validated by zod plus domain
code (no partial SQL updates):
- `FloorPlanDoc` = legacy `SceneFile` v1: `{ version: 1, name, walls[], openings[], furniture[], furnitureScaleFactor }`.
- `StairDoc` = `ProjectState` minus `calculatedMetrics`: `{ projectType, units, displayUnit, stairParams, ladderParams }`.
