//! The only place with SQL for `ai_log`.
use crate::error::AppError;
use rusqlite::{params, Connection};

pub const RETENTION: i64 = 5000;

pub struct Row {
    pub id: i64,
    pub ts: String,
    pub operation: String,
    pub provider: String,
    pub model: String,
    pub outcome: String,
    pub output: Option<String>,
    pub error: Option<String>,
}

pub struct NewRow<'a> {
    pub ts: &'a str,
    pub operation: &'a str,
    pub provider: &'a str,
    pub model: &'a str,
    pub outcome: &'a str,
    pub output: Option<&'a str>,
    pub error: Option<&'a str>,
}

pub fn insert(conn: &Connection, r: &NewRow) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO ai_log (ts, operation, provider, model, outcome, output, error) VALUES (?1,?2,?3,?4,?5,?6,?7)",
        params![r.ts, r.operation, r.provider, r.model, r.outcome, r.output, r.error],
    )?;
    Ok(())
}

/// Keeps only the newest `RETENTION` rows.
pub fn trim(conn: &Connection) -> Result<(), AppError> {
    conn.execute(
        "DELETE FROM ai_log WHERE id <= (SELECT MAX(id) FROM ai_log) - ?1",
        params![RETENTION],
    )?;
    Ok(())
}

fn from_row(row: &rusqlite::Row) -> rusqlite::Result<Row> {
    Ok(Row {
        id: row.get(0)?,
        ts: row.get(1)?,
        operation: row.get(2)?,
        provider: row.get(3)?,
        model: row.get(4)?,
        outcome: row.get(5)?,
        output: row.get(6)?,
        error: row.get(7)?,
    })
}

const COLS: &str = "id, ts, operation, provider, model, outcome, output, error";

/// Newest first. `before` is an exclusive id cursor.
pub fn list(conn: &Connection, limit: i64, before: Option<i64>) -> Result<Vec<Row>, AppError> {
    let sql = format!(
        "SELECT {COLS} FROM ai_log WHERE (?1 IS NULL OR id < ?1) ORDER BY id DESC LIMIT ?2"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![before, limit], from_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Oldest first, for export.
pub fn all_ascending(conn: &Connection) -> Result<Vec<Row>, AppError> {
    let sql = format!("SELECT {COLS} FROM ai_log ORDER BY id ASC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], from_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}
