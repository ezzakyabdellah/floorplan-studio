# Feature: Platform Foundation

## Goal & Current Behavior
- Sets up the app skeleton every other feature builds on: Tauri builder, capability, CSP, error type, SQLite, IPC layer, layer lint rules.
- Legacy: `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`,
  `src-tauri/Cargo.toml`, `src/main.tsx`, `src/App.tsx` (screen state `home|floorplan|stairs`), `src/utils/cn.ts`,
  `src/utils/fileIO.ts#isTauriRuntime`, `vite.config.ts`, `vitest.config.ts`, `.github/workflows/*.yml`.
- Legacy has no DB, no error type, and one command (`get_app_env`). Browser mode falls back to `localStorage` and anchor downloads.

## Data & API Contracts
- `src-tauri/src/error.rs`: `AppError { code: ErrorCode, message, retry_after_seconds: Option<u32>, details: Option<Value> }`
  plus `From<rusqlite::Error>` (→ STORAGE) and `From<std::io::Error>` (→ IO).
- `src-tauri/src/db/mod.rs`: open `$APPLOCALDATA/floorplan-studio.db`, `PRAGMA journal_mode=WAL; foreign_keys=ON`,
  run `migrations/0001_init.sql` (all tables in ARCHITECTURE.md). Held as `State<Db>` (`Mutex<Connection>`).
- Command `app_info() -> { version, dbPath, schemaVersion }`.
- TS `src/domain/shared/result.ts`: `Result<T>`, `ok()`, `err()`. `src/domain/shared/errors.ts`: `DomainError`.
- TS `src/infra/ipc/client.ts`: `call<T>(cmd, args, schema: ZodType<T>): Promise<T>`, which parses errors into `AppError`.
- TS `src/infra/ipc/fake.ts`: in-memory adapter used when `!isTauriRuntime()` (vite dev + vitest).
- ts-rs export to `src/infra/ipc/generated/` (run by `cargo test`; CI fails if the generated files are out of date).

## Edge Cases & Rules
- DB open or migration failure must not panic. Show a fatal-error screen with the DB path and message.
- Migrations are forward-only and run in one transaction at startup. Never edit an applied migration.
- Keep the capability least-privilege (see README "Security & architecture"). Remove `http:default`
  once the AI gateway lands. Keep all fs deny paths (`.ssh`, `.aws`, `.gnupg`, `.kube`, `.docker`, `.azure`, `.gcloud`,
  `.config`, `.env`, `.netrc`, `.npmrc`, keyrings).
- CSP: keep `script-src 'self' 'wasm-unsafe-eval'` and `object-src 'none'`. `withGlobalTauri=false`.
- No shell/process execution. No caller-supplied paths for app data.
- ESLint `no-restricted-imports`: `domain/**` cannot import react/@tauri-apps/infra/state/services;
  `features/**` cannot import `infra/**` or `@tauri-apps/*`.

## Rebuild Checklist
- [ ] Step 1: `error.rs`, `db/` with `0001_init.sql`, `models/` scaffold, ts-rs setup; TS `Result`, `DomainError`, `AppError`.
- [ ] Step 2: `lib.rs` registers state + `app_info`; `infra/ipc/client.ts` + fake adapter; capability/CSP carried over.
- [ ] Step 3: `src/app/App.tsx` router with `home|floorplan|stairs`, error boundary, fatal startup screen; `shared/ui` primitives.
- [ ] Step 4: `cargo test` (migration on a temp DB, AppError serde shape), vitest for `call()` error mapping, lint rule test, CI green.
