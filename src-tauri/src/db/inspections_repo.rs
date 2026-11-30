//! The only place with SQL for inspections.
use crate::error::{AppError, ErrorCode};
use crate::models::inspection::{InspectionItem, InspectionOverall, InspectionRecord};
use rusqlite::{params, Connection, OptionalExtension, Row};

fn record_from(row: &Row) -> rusqlite::Result<(InspectionRecord, String)> {
    let overall: String = row.get(5)?;
    Ok((
        InspectionRecord {
            id: row.get(0)?,
            project_name: row.get(1)?,
            project_type: row.get(2)?,
            inspector: row.get(3)?,
            inspected_at: row.get(4)?,
            items: Vec::new(),
            overall: InspectionOverall::parse(&overall).unwrap_or(InspectionOverall::Incomplete),
        },
        row.get(6)?,
    ))
}

fn with_items(
    (mut record, items): (InspectionRecord, String),
) -> Result<InspectionRecord, AppError> {
    record.items = serde_json::from_str::<Vec<InspectionItem>>(&items).map_err(|e| {
        AppError::new(
            ErrorCode::Storage,
            format!("Stored inspection is corrupt: {e}"),
        )
    })?;
    Ok(record)
}

const SELECT: &str = "SELECT id, project_name, project_type, inspector, inspected_at, overall, items_json FROM inspections";

/// `project_id = None` lists the unlinked (legacy) records.
pub fn list(
    conn: &Connection,
    project_id: Option<&str>,
) -> Result<Vec<InspectionRecord>, AppError> {
    let sql = format!("{SELECT} WHERE project_id IS ?1 ORDER BY inspected_at DESC, rowid DESC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![project_id], record_from)?;
    rows.map(|r| with_items(r?)).collect()
}

pub fn exists(conn: &Connection, id: &str) -> Result<bool, AppError> {
    Ok(conn
        .query_row(
            "SELECT 1 FROM inspections WHERE id = ?1",
            params![id],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

pub fn insert(
    conn: &Connection,
    project_id: Option<&str>,
    record: &InspectionRecord,
) -> Result<(), AppError> {
    let items = serde_json::to_string(&record.items)
        .map_err(|e| AppError::new(ErrorCode::Storage, e.to_string()))?;
    conn.execute(
        "INSERT INTO inspections (id, project_id, project_name, project_type, inspector, inspected_at, overall, items_json)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
        params![record.id, project_id, record.project_name, record.project_type, record.inspector, record.inspected_at, record.overall.as_str(), items],
    )?;
    Ok(())
}

pub fn delete(conn: &Connection, id: &str) -> Result<usize, AppError> {
    Ok(conn.execute("DELETE FROM inspections WHERE id = ?1", params![id])?)
}

/// Keeps the newest `keep` records of one project (or of the unlinked group).
pub fn prune(conn: &Connection, project_id: Option<&str>, keep: u32) -> Result<(), AppError> {
    conn.execute(
        "DELETE FROM inspections WHERE project_id IS ?1 AND id NOT IN
         (SELECT id FROM inspections WHERE project_id IS ?1 ORDER BY inspected_at DESC, rowid DESC LIMIT ?2)",
        params![project_id, keep],
    )?;
    Ok(())
}
