# Feature: Settings & Secrets

## Goal & Current Behavior
- Stores user preferences and the Gemini API key, and shows configuration warnings.
- Legacy: `src-tauri/src/config.rs` (per-user `.env` in `app_config_dir()`, template, `parse_env`, process-env override,
  placeholder detection, `0600` perms), `src/services/appEnv.ts`, `src/components/ui/EnvConfigWarning.tsx`,
  `src/components/ui/RuntimeDependencyStatus.tsx`, `.env.example`.
- Legacy prefs live in `localStorage`: `floorplan-studio:display-unit`, `:show-furniture`, `:scene-environment`,
  `:furniture-scale-factor`, `:ai-provider`. Legacy `get_app_env` returns the raw API key to the WebView.

## Data & API Contracts
- Table `settings(key, value_json)`. Keys, types, and defaults:
  - `floorplan.displayUnit`: `ft|in|mm|cm|m`, default `ft`
  - `floorplan.showFurniture`: bool, default `true`
  - `floorplan.environment`: `sunny|night`, default `sunny`
  - `floorplan.furnitureScaleFactor`: number in [0.1, 3], default `1`
  - `ai.providerPreference`: `auto|gemini|ollama`, default `auto`
  - `ai.geminiModel`: default `gemini-4-hydrogen`. `ai.geminiFastModel`: default `gemini-3.5-flash-lite`
  - `migration.localStorageV1`: bool (one-shot flag)
- Commands: `settings_get_all() -> Settings`; `settings_set(key, value) -> Settings` (rejects unknown key or bad value: VALIDATION).
- Commands: `secrets_status() -> { geminiConfigured: bool, source: 'env'|'keyring'|'none' }`;
  `secrets_set_gemini_key(key: string)`; `secrets_clear_gemini_key()`.
- Command `settings_import_legacy(prefs: Record<string,string>)`. The WebView reads the legacy localStorage keys once and sends them here.
- TS: `services/settingsService.ts`, store `state/settingsStore.ts`, UI `features/settings/*`, banner `features/settings/ConfigBanner.tsx`.

## Edge Cases & Rules
- A key is missing if it is blank, whitespace-only, or the placeholder `your-google-ai-studio-api-key`.
- Precedence: process env `GEMINI_API_KEY` > keyring > none.
- Never return the key over IPC. Never log it. Never write it to SQLite.
- First-run migration: if the legacy `<app_config_dir>/.env` has a real key, write it to the keyring and only then blank
  `GEMINI_API_KEY=` in that file (keep the comments). Never delete the file. Copy `GEMINI_MODEL`/`GEMINI_FAST_MODEL` into settings.
- Legacy `.env` parse rules: skip `#` and blank lines, strip `export `, split on the first `=`, keys `[A-Za-z0-9_]`, unquote `"…"`/`'…'`.
- If the keyring is unavailable (e.g. Linux without a secret service), return NOT_CONFIGURED with guidance. Env override still works.
- Invalid stored setting values fall back to the default on read (legacy behavior) and are not repaired silently on write.
- Legacy prefs import is idempotent (guarded by `migration.localStorageV1`). Unknown or invalid values are ignored.
- The banner shows when Gemini is not configured and the preference is `gemini`. It has a Reload action. Ollama status links to
  `https://ollama.com/download` and suggests `ollama pull llama3.2`.

## Rebuild Checklist
- [ ] Step 1: settings key registry (Rust enum + validator) and TS zod mirror; keyring wrapper trait (mockable).
- [ ] Step 2: `services/settings.rs`, `services/secrets.rs`, `services/migration.rs` (.env → keyring), commands.
- [ ] Step 3: settings store + settings panel (key entry is write-only), config banner, runtime dependency status.
- [ ] Step 4: port `config.rs` parse tests; tests for precedence, migration idempotency, key never in IPC payloads, invalid-value fallback.
