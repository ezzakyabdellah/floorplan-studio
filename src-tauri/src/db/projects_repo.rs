//! The only place with SQL for projects and revisions.
use crate::error::{AppError, ErrorCode};
use crate::models::project::{Project, ProjectKind, ProjectSummary, Revision};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde_json::Value;

const SUMMARY_SELECT: &str = "SELECT p.id, p.kind, p.name, p.created_at, p.updated_at,
    (SELECT COUNT(*) FROM revisions r WHERE r.project_id = p.id) FROM projects p";

fn summary_from(row: &Row) -> rusqlite::Result<ProjectSummary> {
    let kind: String = row.get(1)?;
    Ok(ProjectSummary {
        id: row.get(0)?,
        kind: ProjectKind::parse(&kind).unwrap_or(ProjectKind::Floorplan),
        name: row.get(2)?,
        created_at: row.get(3)?,
        updated_at: row.get(4)?,
        revision_count: row.get(5)?,
    })
}

fn parse_doc(text: String) -> Result<Value, AppError> {
    serde_json::from_str(&text).map_err(|e| {
        AppError::new(
            ErrorCode::Storage,
            format!("Stored document is corrupt: {e}"),
        )
    })
}

pub fn list(conn: &Connection, kind: Option<ProjectKind>) -> Result<Vec<ProjectSummary>, AppError> {
    let sql = format!(
        "{SUMMARY_SELECT} WHERE (?1 IS NULL OR p.kind = ?1) ORDER BY p.updated_at DESC, p.id"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![kind.map(|k| k.as_str())], summary_from)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn summary(conn: &Connection, id: &str) -> Result<Option<ProjectSummary>, AppError> {
    let sql = format!("{SUMMARY_SELECT} WHERE p.id = ?1");
    Ok(conn.query_row(&sql, params![id], summary_from).optional()?)
}

pub fn get(conn: &Connection, id: &str) -> Result<Option<Project>, AppError> {
    let Some(summary) = summary(conn, id)? else {
        return Ok(None);
    };
    let doc: String = conn.query_row(
        "SELECT doc_json FROM projects WHERE id = ?1",
        params![id],
        |r| r.get(0),
    )?;
    Ok(Some(Project {
        summary,
        doc: parse_doc(doc)?,
    }))
}

pub fn exists(conn: &Connection, id: &str) -> Result<bool, AppError> {
    Ok(conn
        .query_row("SELECT 1 FROM projects WHERE id = ?1", params![id], |_| {
            Ok(())
        })
        .optional()?
        .is_some())
}

#[allow(clippy::too_many_arguments)]
pub fn insert(
    conn: &Connection,
    id: &str,
    kind: ProjectKind,
    name: &str,
    doc: &Value,
    created_at: &str,
    updated_at: &str,
) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO projects (id, kind, name, doc_json, doc_version, created_at, updated_at) VALUES (?1,?2,?3,?4,1,?5,?6)",
        params![id, kind.as_str(), name, doc.to_string(), created_at, updated_at],
    )?;
    Ok(())
}

pub fn update_doc(
    conn: &Connection,
    id: &str,
    doc: &Value,
    updated_at: &str,
) -> Result<(), AppError> {
    conn.execute(
        "UPDATE projects SET doc_json = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, doc.to_string(), updated_at],
    )?;
    Ok(())
}

pub fn update_name(conn: &Connection, id: &str, name: &str) -> Result<usize, AppError> {
    Ok(conn.execute(
        "UPDATE projects SET name = ?2 WHERE id = ?1",
        params![id, name],
    )?)
}

pub fn delete(conn: &Connection, id: &str) -> Result<usize, AppError> {
    Ok(conn.execute("DELETE FROM projects WHERE id = ?1", params![id])?)
}

pub fn kind_of(conn: &Connection, id: &str) -> Result<Option<ProjectKind>, AppError> {
    let k: Option<String> = conn
        .query_row(
            "SELECT kind FROM projects WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(k.and_then(|k| ProjectKind::parse(&k)))
}

fn revision_from(row: &Row) -> rusqlite::Result<(Revision, String)> {
    Ok((
        Revision {
            id: row.get(0)?,
            project_id: row.get(1)?,
            label: row.get(2)?,
            saved_at: row.get(3)?,
            doc: Value::Null,
        },
        row.get(4)?,
    ))
}

pub fn revisions(conn: &Connection, project_id: &str) -> Result<Vec<Revision>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, project_id, label, saved_at, doc_json FROM revisions WHERE project_id = ?1 ORDER BY saved_at, rowid",
    )?;
    let rows = stmt.query_map(params![project_id], revision_from)?;
    let mut out = Vec::new();
    for r in rows {
        let (mut rev, doc) = r?;
        rev.doc = parse_doc(doc)?;
        out.push(rev);
    }
    Ok(out)
}

pub fn revision(conn: &Connection, id: &str) -> Result<Option<Revision>, AppError> {
    let row = conn
        .query_row(
            "SELECT id, project_id, label, saved_at, doc_json FROM revisions WHERE id = ?1",
            params![id],
            revision_from,
        )
        .optional()?;
    match row {
        Some((mut rev, doc)) => {
            rev.doc = parse_doc(doc)?;
            Ok(Some(rev))
        }
        None => Ok(None),
    }
}

pub fn revision_count(conn: &Connection, project_id: &str) -> Result<u32, AppError> {
    Ok(conn.query_row(
        "SELECT COUNT(*) FROM revisions WHERE project_id = ?1",
        params![project_id],
        |r| r.get(0),
    )?)
}

pub fn revision_exists(conn: &Connection, id: &str) -> Result<bool, AppError> {
    Ok(conn
        .query_row("SELECT 1 FROM revisions WHERE id = ?1", params![id], |_| {
            Ok(())
        })
        .optional()?
        .is_some())
}

pub fn insert_revision(
    conn: &Connection,
    id: &str,
    project_id: &str,
    label: &str,
    doc: &Value,
    saved_at: &str,
) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO revisions (id, project_id, label, doc_json, doc_version, saved_at) VALUES (?1,?2,?3,?4,1,?5)",
        params![id, project_id, label, doc.to_string(), saved_at],
    )?;
    Ok(())
}
