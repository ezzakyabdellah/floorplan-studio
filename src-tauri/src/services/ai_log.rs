use crate::db::ai_log_repo as repo;
use crate::error::{AppError, ErrorCode};
use rusqlite::Connection;
use serde::Serialize;
use serde_json::{json, Value};
use ts_rs::TS;

pub const MAX_LIST: i64 = 500;

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct AiLogEntry {
    pub id: i64,
    pub ts: String,
    pub operation: String,
    pub provider: String,
    pub model: String,
    pub outcome: String,
    pub output: Option<String>,
    pub error: Option<String>,
}

fn entry(r: repo::Row) -> AiLogEntry {
    AiLogEntry {
        id: r.id,
        ts: r.ts,
        operation: r.operation,
        provider: r.provider,
        model: r.model,
        outcome: r.outcome,
        output: r.output,
        error: r.error,
    }
}

/// Appends an entry. Logging must never fail a request, so callers ignore the result.
pub fn record(
    conn: &Connection,
    ts: &str,
    operation: &str,
    provider: &str,
    model: &str,
    result: Result<&str, &str>,
) -> Result<(), AppError> {
    let (outcome, output, error) = match result {
        Ok(text) => ("output", Some(text), None),
        Err(message) => ("error", None, Some(message)),
    };
    repo::insert(
        conn,
        &repo::NewRow {
            ts,
            operation,
            provider,
            model,
            outcome,
            output,
            error,
        },
    )?;
    repo::trim(conn)
}

/// Records an error the app detected itself (for example a model reply that failed validation), so the AI
/// log still shows it. The message is trimmed and capped; the operation label is required.
pub fn record_client_error(
    conn: &Connection,
    ts: &str,
    operation: &str,
    provider: Option<&str>,
    model: Option<&str>,
    message: &str,
) -> Result<(), AppError> {
    const MAX_LABEL: usize = 120;
    const MAX_MESSAGE: usize = 2000;
    let operation = operation.trim();
    if operation.is_empty() || operation.chars().count() > MAX_LABEL {
        return Err(AppError::new(
            ErrorCode::Validation,
            "operation must be 1 to 120 characters.",
        ));
    }
    let label = |v: Option<&str>| {
        let t = v
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .unwrap_or("unknown");
        t.chars().take(MAX_LABEL).collect::<String>()
    };
    let message: String = message.trim().chars().take(MAX_MESSAGE).collect();
    let message = if message.is_empty() {
        "Unknown error.".to_string()
    } else {
        message
    };
    record(
        conn,
        ts,
        operation,
        &label(provider),
        &label(model),
        Err(&message),
    )
}

pub fn list(
    conn: &Connection,
    limit: Option<i64>,
    before: Option<i64>,
) -> Result<Vec<AiLogEntry>, AppError> {
    let limit = limit.unwrap_or(100);
    if !(1..=MAX_LIST).contains(&limit) {
        return Err(AppError::new(
            ErrorCode::Validation,
            "limit must be between 1 and 500.",
        ));
    }
    Ok(repo::list(conn, limit, before)?
        .into_iter()
        .map(entry)
        .collect())
}

pub fn export_jsonl(conn: &Connection) -> Result<String, AppError> {
    let mut out = String::new();
    for r in repo::all_ascending(conn)? {
        let mut v = json!({ "ts": r.ts, "operation": r.operation, "provider": r.provider, "model": r.model, "outcome": r.outcome });
        if let Some(o) = r.output {
            v["output"] = Value::String(o);
        }
        if let Some(e) = r.error {
            v["error"] = Value::String(e);
        }
        out.push_str(&v.to_string());
        out.push('\n');
    }
    Ok(out)
}

/// Imports legacy JSONL text (`{timestamp, operation, model, outcome, output?, error?}` per line).
/// Bad lines are skipped; only the newest `RETENTION` entries are kept. Returns the number imported.
pub fn import_legacy(conn: &mut Connection, sources: &[&str]) -> Result<u32, AppError> {
    struct Legacy {
        ts: String,
        operation: String,
        model: String,
        outcome: &'static str,
        output: Option<String>,
        error: Option<String>,
    }
    let mut rows: Vec<Legacy> = Vec::new();
    for line in sources.iter().flat_map(|s| s.lines()) {
        let Ok(v) = serde_json::from_str::<Value>(line.trim()) else {
            continue;
        };
        let s = |k: &str| v.get(k).and_then(Value::as_str).map(str::to_string);
        let (Some(ts), Some(operation), Some(model)) = (s("timestamp"), s("operation"), s("model"))
        else {
            continue;
        };
        let outcome = match v.get("outcome").and_then(Value::as_str) {
            Some("output") => "output",
            Some("error") => "error",
            _ => continue,
        };
        rows.push(Legacy {
            ts,
            operation,
            model,
            outcome,
            output: s("output"),
            error: s("error"),
        });
    }
    rows.sort_by(|a, b| a.ts.cmp(&b.ts)); // stable: keeps file order for equal timestamps
    let skip = rows.len().saturating_sub(repo::RETENTION as usize);
    let tx = conn.transaction()?;
    let mut imported = 0;
    for r in rows.iter().skip(skip) {
        repo::insert(
            &tx,
            &repo::NewRow {
                ts: &r.ts,
                operation: &r.operation,
                provider: "unknown",
                model: &r.model,
                outcome: r.outcome,
                output: r.output.as_deref(),
                error: r.error.as_deref(),
            },
        )?;
        imported += 1;
    }
    repo::trim(&tx)?;
    tx.commit()?;
    Ok(imported)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn open() -> (tempfile::TempDir, db::Db) {
        let dir = tempfile::tempdir().unwrap();
        let db = db::open(&dir.path().join("t.db")).unwrap();
        (dir, db)
    }

    #[test]
    fn records_lists_newest_first_and_paginates() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        record(&c, "t1", "op1", "gemini", "m", Ok("out")).unwrap();
        record(&c, "t2", "op2", "ollama", "m", Err("bad")).unwrap();
        record(&c, "t3", "op3", "ollama", "m", Ok("out3")).unwrap();
        let all = list(&c, None, None).unwrap();
        assert_eq!(
            all.iter().map(|e| e.operation.as_str()).collect::<Vec<_>>(),
            ["op3", "op2", "op1"]
        );
        assert_eq!(all[1].outcome, "error");
        assert_eq!(all[1].error.as_deref(), Some("bad"));
        let page = list(&c, Some(1), Some(all[0].id)).unwrap();
        assert_eq!(page[0].operation, "op2");
        assert_eq!(
            list(&c, Some(501), None).unwrap_err().code,
            ErrorCode::Validation
        );
        assert_eq!(
            list(&c, Some(0), None).unwrap_err().code,
            ErrorCode::Validation
        );
    }

    #[test]
    fn retention_keeps_newest_5000() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        for i in 0..5010 {
            c.execute("INSERT INTO ai_log (ts, operation, provider, model, outcome) VALUES (?1,'o','p','m','output')", [format!("{i:05}")]).unwrap();
        }
        record(&c, "last", "op", "p", "m", Ok("x")).unwrap();
        let n: i64 = c
            .query_row("SELECT COUNT(*) FROM ai_log", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 5000);
        let oldest: String = c
            .query_row("SELECT ts FROM ai_log ORDER BY id LIMIT 1", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(oldest, "00011");
    }

    #[test]
    fn client_errors_are_validated_capped_and_logged_as_errors() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        record_client_error(
            &c,
            "t1",
            " stairs-copilot ",
            None,
            Some("  "),
            &"x".repeat(5000),
        )
        .unwrap();
        let e = &list(&c, None, None).unwrap()[0];
        assert_eq!(
            (
                e.operation.as_str(),
                e.provider.as_str(),
                e.model.as_str(),
                e.outcome.as_str()
            ),
            ("stairs-copilot", "unknown", "unknown", "error")
        );
        assert_eq!(e.error.as_ref().unwrap().chars().count(), 2000);
        record_client_error(&c, "t2", "op", Some("gemini"), Some("m"), "   ").unwrap();
        assert_eq!(
            list(&c, Some(1), None).unwrap()[0].error.as_deref(),
            Some("Unknown error.")
        );
        assert_eq!(
            record_client_error(&c, "t3", "  ", None, None, "x")
                .unwrap_err()
                .code,
            ErrorCode::Validation
        );
        assert_eq!(
            record_client_error(&c, "t3", &"o".repeat(121), None, None, "x")
                .unwrap_err()
                .code,
            ErrorCode::Validation
        );
    }

    #[test]
    fn export_is_jsonl_oldest_first() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        record(&c, "t1", "a", "gemini", "m", Ok("hello")).unwrap();
        record(&c, "t2", "b", "ollama", "m", Err("nope")).unwrap();
        let text = export_jsonl(&c).unwrap();
        let lines: Vec<Value> = text
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0]["output"], "hello");
        assert_eq!(lines[1]["error"], "nope");
        assert!(lines[0].get("error").is_none());
    }

    #[test]
    fn legacy_import_skips_bad_lines_and_keeps_newest() {
        let (_d, db) = open();
        let mut c = db.conn.lock().unwrap();
        let file = "{\"timestamp\":\"2024-01-02\",\"operation\":\"b\",\"model\":\"m\",\"outcome\":\"error\",\"error\":\"e\"}\nnot json\n{\"timestamp\":\"2024-01-01\",\"operation\":\"a\",\"model\":\"m\",\"outcome\":\"output\",\"output\":\"o\"}\n{\"operation\":\"no-ts\"}\n";
        let local = "{\"timestamp\":\"2024-01-03\",\"operation\":\"c\",\"model\":\"m\",\"outcome\":\"output\",\"output\":\"o3\"}\n{\"timestamp\":\"x\",\"operation\":\"d\",\"model\":\"m\",\"outcome\":\"weird\"}\n";
        assert_eq!(import_legacy(&mut c, &[file, local]).unwrap(), 3);
        let all = list(&c, None, None).unwrap();
        assert_eq!(
            all.iter().map(|e| e.operation.as_str()).collect::<Vec<_>>(),
            ["c", "b", "a"]
        );
        assert_eq!(all[0].provider, "unknown");
    }

    #[test]
    fn legacy_import_caps_at_retention() {
        let (_d, db) = open();
        let mut c = db.conn.lock().unwrap();
        let text: String = (0..5100)
            .map(|i| format!("{{\"timestamp\":\"{i:05}\",\"operation\":\"o\",\"model\":\"m\",\"outcome\":\"output\",\"output\":\"x\"}}\n"))
            .collect();
        assert_eq!(import_legacy(&mut c, &[&text]).unwrap(), 5000);
        let oldest: String = c
            .query_row("SELECT ts FROM ai_log ORDER BY id LIMIT 1", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(oldest, "00100");
    }
}
