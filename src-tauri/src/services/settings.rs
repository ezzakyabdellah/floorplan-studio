use crate::error::{AppError, ErrorCode};
use rusqlite::{params, Connection};
use serde_json::{json, Map, Value};

pub const MIGRATION_FLAG: &str = "migration.localStorageV1";
pub const AI_LOG_MIGRATION_FLAG: &str = "migration.aiLogV1";

type Validator = fn(&Value) -> bool;

struct Def {
    key: &'static str,
    default: fn() -> Value,
    valid: Validator,
}

fn one_of(v: &Value, options: &[&str]) -> bool {
    v.as_str().is_some_and(|s| options.contains(&s))
}

fn non_empty_str(v: &Value) -> bool {
    v.as_str()
        .is_some_and(|s| !s.trim().is_empty() && s.len() <= 200)
}

const REGISTRY: &[Def] = &[
    Def {
        key: "floorplan.displayUnit",
        default: || json!("ft"),
        valid: |v| one_of(v, &["ft", "in", "mm", "cm", "m"]),
    },
    Def {
        key: "floorplan.showFurniture",
        default: || json!(true),
        valid: |v| v.is_boolean(),
    },
    Def {
        key: "floorplan.environment",
        default: || json!("sunny"),
        valid: |v| one_of(v, &["sunny", "night"]),
    },
    Def {
        key: "floorplan.furnitureScaleFactor",
        default: || json!(1),
        valid: |v| v.as_f64().is_some_and(|n| (0.1..=3.0).contains(&n)),
    },
    Def {
        key: "ai.providerPreference",
        default: || json!("auto"),
        valid: |v| one_of(v, &["auto", "gemini", "ollama"]),
    },
    Def {
        key: "ai.geminiModel",
        default: || json!("gemini-4-hydrogen"),
        valid: non_empty_str,
    },
    Def {
        key: "ai.geminiFastModel",
        default: || json!("gemini-3.5-flash-lite"),
        valid: non_empty_str,
    },
    Def {
        key: "ai.ollamaModel",
        default: || json!(""),
        valid: |v| v.as_str().is_some_and(|s| s.len() <= 200 && s.trim() == s),
    },
    Def {
        key: MIGRATION_FLAG,
        default: || json!(false),
        valid: |v| v.is_boolean(),
    },
    Def {
        key: AI_LOG_MIGRATION_FLAG,
        default: || json!(false),
        valid: |v| v.is_boolean(),
    },
];

fn def(key: &str) -> Option<&'static Def> {
    REGISTRY.iter().find(|d| d.key == key)
}

fn read_raw(conn: &Connection, key: &str) -> Result<Option<Value>, AppError> {
    let mut stmt = conn.prepare("SELECT value_json FROM settings WHERE key = ?1")?;
    let mut rows = stmt.query(params![key])?;
    match rows.next()? {
        Some(row) => {
            let text: String = row.get(0)?;
            Ok(serde_json::from_str(&text).ok())
        }
        None => Ok(None),
    }
}

/// All settings, with defaults for missing or invalid stored values (not repaired in storage).
pub fn get_all(conn: &Connection) -> Result<Map<String, Value>, AppError> {
    let mut out = Map::new();
    for d in REGISTRY {
        let value = match read_raw(conn, d.key)? {
            Some(v) if (d.valid)(&v) => v,
            _ => (d.default)(),
        };
        out.insert(d.key.to_string(), value);
    }
    Ok(out)
}

pub fn is_stored(conn: &Connection, key: &str) -> Result<bool, AppError> {
    Ok(read_raw(conn, key)?.is_some())
}

pub fn set(conn: &Connection, key: &str, value: &Value) -> Result<Map<String, Value>, AppError> {
    let d = def(key).ok_or_else(|| {
        AppError::new(ErrorCode::Validation, format!("Unknown setting \"{key}\"."))
    })?;
    if !(d.valid)(value) {
        return Err(AppError::new(
            ErrorCode::Validation,
            format!("Invalid value for setting \"{key}\"."),
        ));
    }
    conn.execute(
        "INSERT INTO settings (key, value_json) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
        params![key, value.to_string()],
    )?;
    get_all(conn)
}

/// One-shot import of legacy localStorage preferences (string values keyed by the legacy storage key).
/// Unknown or invalid values are ignored. Guarded by `migration.localStorageV1`.
pub fn import_legacy(
    conn: &Connection,
    prefs: &std::collections::HashMap<String, String>,
) -> Result<Map<String, Value>, AppError> {
    if get_all(conn)?.get(MIGRATION_FLAG) == Some(&json!(true)) {
        return get_all(conn);
    }
    const MAP: &[(&str, &str)] = &[
        ("floorplan-studio:display-unit", "floorplan.displayUnit"),
        ("floorplan-studio:show-furniture", "floorplan.showFurniture"),
        (
            "floorplan-studio:scene-environment",
            "floorplan.environment",
        ),
        (
            "floorplan-studio:furniture-scale-factor",
            "floorplan.furnitureScaleFactor",
        ),
        ("floorplan-studio:ai-provider", "ai.providerPreference"),
    ];
    for (legacy, key) in MAP {
        let Some(raw) = prefs.get(*legacy) else {
            continue;
        };
        let value = match *key {
            "floorplan.showFurniture" => json!(raw != "false"),
            "floorplan.furnitureScaleFactor" => match raw.trim().parse::<f64>() {
                Ok(n) if n.is_finite() => json!(n),
                _ => continue,
            },
            _ => json!(raw),
        };
        let d = def(key).expect("registered");
        if (d.valid)(&value) && !is_stored(conn, key)? {
            set(conn, key, &value)?;
        }
    }
    set(conn, MIGRATION_FLAG, &json!(true))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use std::collections::HashMap;

    fn conn() -> (tempfile::TempDir, db::Db) {
        let dir = tempfile::tempdir().unwrap();
        let db = db::open(&dir.path().join("t.db")).unwrap();
        (dir, db)
    }

    #[test]
    fn defaults_and_set() {
        let (_d, db) = conn();
        let c = db.conn.lock().unwrap();
        assert_eq!(get_all(&c).unwrap()["floorplan.displayUnit"], json!("ft"));
        let all = set(&c, "floorplan.displayUnit", &json!("mm")).unwrap();
        assert_eq!(all["floorplan.displayUnit"], json!("mm"));
    }

    #[test]
    fn rejects_unknown_key_and_bad_values() {
        let (_d, db) = conn();
        let c = db.conn.lock().unwrap();
        assert_eq!(
            set(&c, "nope", &json!(1)).unwrap_err().code,
            ErrorCode::Validation
        );
        assert!(set(&c, "floorplan.furnitureScaleFactor", &json!(5)).is_err());
        assert!(set(&c, "floorplan.displayUnit", &json!("yd")).is_err());
        assert!(set(&c, "ai.geminiModel", &json!("  ")).is_err());
    }

    #[test]
    fn invalid_stored_value_falls_back_without_repair() {
        let (_d, db) = conn();
        let c = db.conn.lock().unwrap();
        c.execute(
            "INSERT INTO settings VALUES ('floorplan.environment', '\"purple\"')",
            [],
        )
        .unwrap();
        assert_eq!(
            get_all(&c).unwrap()["floorplan.environment"],
            json!("sunny")
        );
        let stored: String = c
            .query_row(
                "SELECT value_json FROM settings WHERE key='floorplan.environment'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(stored, "\"purple\"");
    }

    #[test]
    fn legacy_import_is_idempotent_and_ignores_invalid() {
        let (_d, db) = conn();
        let c = db.conn.lock().unwrap();
        let prefs: HashMap<String, String> = [
            ("floorplan-studio:display-unit", "m"),
            ("floorplan-studio:show-furniture", "false"),
            ("floorplan-studio:furniture-scale-factor", "9"),
            ("floorplan-studio:scene-environment", "night"),
            ("floorplan-studio:ai-provider", "bogus"),
        ]
        .into_iter()
        .map(|(a, b)| (a.to_string(), b.to_string()))
        .collect();
        let all = import_legacy(&c, &prefs).unwrap();
        assert_eq!(all["floorplan.displayUnit"], json!("m"));
        assert_eq!(all["floorplan.showFurniture"], json!(false));
        assert_eq!(all["floorplan.environment"], json!("night"));
        assert_eq!(all["floorplan.furnitureScaleFactor"], json!(1));
        assert_eq!(all["ai.providerPreference"], json!("auto"));
        assert_eq!(all[MIGRATION_FLAG], json!(true));

        let other: HashMap<String, String> = [(
            "floorplan-studio:display-unit".to_string(),
            "cm".to_string(),
        )]
        .into();
        assert_eq!(
            import_legacy(&c, &other).unwrap()["floorplan.displayUnit"],
            json!("m")
        );
    }
}
