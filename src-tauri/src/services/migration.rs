//! First-run migration of the legacy `<app_config_dir>/.env` into the keyring and settings.
use super::secrets::{is_real_key, KeyStore};
use super::settings;
use crate::error::AppError;
use rusqlite::Connection;
use serde_json::json;
use std::collections::BTreeMap;
use std::path::Path;

pub fn parse_env(contents: &str) -> BTreeMap<String, String> {
    let mut values = BTreeMap::new();
    for raw_line in contents.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let line = line.strip_prefix("export ").unwrap_or(line).trim_start();
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let key = key.trim();
        if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            continue;
        }
        values.insert(key.to_string(), unquote(value.trim()));
    }
    values
}

fn unquote(value: &str) -> String {
    let b = value.as_bytes();
    if b.len() >= 2
        && ((b[0] == b'"' && b[b.len() - 1] == b'"') || (b[0] == b'\'' && b[b.len() - 1] == b'\''))
    {
        return value[1..value.len() - 1].to_string();
    }
    value.to_string()
}

/// Blanks `GEMINI_API_KEY=` while keeping every other line (comments included).
fn blank_key(contents: &str) -> String {
    let mut out: Vec<String> = contents
        .lines()
        .map(|line| {
            let t = line.trim();
            let t = t.strip_prefix("export ").unwrap_or(t).trim_start();
            if !t.starts_with('#')
                && t.split_once('=')
                    .is_some_and(|(k, _)| k.trim() == "GEMINI_API_KEY")
            {
                "GEMINI_API_KEY=".to_string()
            } else {
                line.to_string()
            }
        })
        .collect();
    if contents.ends_with('\n') {
        out.push(String::new());
    }
    out.join("\n")
}

/// Idempotent: after the key is blanked a rerun finds nothing to move. The file is never deleted.
pub fn migrate_legacy_env(
    env_path: &Path,
    store: &dyn KeyStore,
    conn: &Connection,
) -> Result<(), AppError> {
    let Ok(contents) = std::fs::read_to_string(env_path) else {
        return Ok(());
    };
    let values = parse_env(&contents);

    for (env_key, setting) in [
        ("GEMINI_MODEL", "ai.geminiModel"),
        ("GEMINI_FAST_MODEL", "ai.geminiFastModel"),
    ] {
        if let Some(v) = values.get(env_key) {
            if !settings::is_stored(conn, setting)? {
                let _ = settings::set(conn, setting, &json!(v)); // invalid values are ignored
            }
        }
    }

    if let Some(key) = values.get("GEMINI_API_KEY").filter(|k| is_real_key(k)) {
        // Only blank the file once the keyring write succeeded.
        store.set(key.trim())?;
        std::fs::write(env_path, blank_key(&contents))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::secrets::tests::MemStore;
    use super::*;
    use crate::db;

    #[test]
    fn parses_comments_blank_lines_exports_and_quotes() {
        let p = parse_env(
            "\n# a comment\nGEMINI_API_KEY=abc123\nexport GEMINI_MODEL=\"gemini-4-hydrogen\"\nGEMINI_FAST_MODEL='gemini-3.5-flash-lite'\nINVALID KEY=ignored\nNO_EQUALS\n",
        );
        assert_eq!(p["GEMINI_API_KEY"], "abc123");
        assert_eq!(p["GEMINI_MODEL"], "gemini-4-hydrogen");
        assert_eq!(p["GEMINI_FAST_MODEL"], "gemini-3.5-flash-lite");
        assert!(!p.contains_key("INVALID KEY"));
        assert!(!p.contains_key("NO_EQUALS"));
    }

    #[test]
    fn keeps_values_containing_equals_signs() {
        assert_eq!(
            parse_env("GEMINI_API_KEY=abc=def\n")["GEMINI_API_KEY"],
            "abc=def"
        );
    }

    #[test]
    fn migrates_key_and_models_idempotently() {
        let dir = tempfile::tempdir().unwrap();
        let env = dir.path().join(".env");
        std::fs::write(
            &env,
            "# keep me\nGEMINI_API_KEY=AIza-real\nGEMINI_MODEL=my-model\n",
        )
        .unwrap();
        let db = db::open(&dir.path().join("t.db")).unwrap();
        let conn = db.conn.lock().unwrap();
        let store = MemStore::default();

        migrate_legacy_env(&env, &store, &conn).unwrap();
        assert_eq!(store.get().unwrap().as_deref(), Some("AIza-real"));
        let after = std::fs::read_to_string(&env).unwrap();
        assert_eq!(after, "# keep me\nGEMINI_API_KEY=\nGEMINI_MODEL=my-model\n");
        assert_eq!(
            settings::get_all(&conn).unwrap()["ai.geminiModel"],
            json!("my-model")
        );

        // Rerun with a different keyring value: nothing is overwritten.
        store.set("newer").unwrap();
        migrate_legacy_env(&env, &store, &conn).unwrap();
        assert_eq!(store.get().unwrap().as_deref(), Some("newer"));
        assert_eq!(std::fs::read_to_string(&env).unwrap(), after);
    }

    #[test]
    fn placeholder_key_is_not_migrated_and_missing_file_is_ok() {
        let dir = tempfile::tempdir().unwrap();
        let env = dir.path().join(".env");
        let db = db::open(&dir.path().join("t.db")).unwrap();
        let conn = db.conn.lock().unwrap();
        let store = MemStore::default();
        migrate_legacy_env(&env, &store, &conn).unwrap();
        std::fs::write(&env, "GEMINI_API_KEY=your-google-ai-studio-api-key\n").unwrap();
        migrate_legacy_env(&env, &store, &conn).unwrap();
        assert!(store.get().unwrap().is_none());
    }
}
