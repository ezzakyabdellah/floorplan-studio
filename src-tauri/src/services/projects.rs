use crate::db::projects_repo as repo;
use crate::error::{AppError, ErrorCode};
use crate::models::project::{
    LegacyImportResult, Project, ProjectCreate, ProjectKind, ProjectSave, ProjectSummary, Revision,
};
use rusqlite::Connection;
use serde_json::{Map, Value};
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

const MAX_DOC_BYTES: usize = 20 * 1024 * 1024;

pub fn now_iso() -> String {
    OffsetDateTime::now_utc().format(&Rfc3339).expect("rfc3339")
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

fn normalize_name(name: &str, kind: ProjectKind) -> String {
    let t = name.trim();
    if t.is_empty() {
        kind.default_name().to_string()
    } else {
        t.to_string()
    }
}

fn is_stair_doc(doc: &Value) -> bool {
    doc.as_object().is_some_and(|o| {
        matches!(
            o.get("projectType").and_then(Value::as_str),
            Some("staircase" | "ladder")
        ) && matches!(
            o.get("units").and_then(Value::as_str),
            Some("imperial" | "metric")
        ) && o.get("stairParams").is_some_and(Value::is_object)
            && o.get("ladderParams").is_some_and(Value::is_object)
    })
}

/// Shape check only; field-level sanitising stays in TS (zod + domain).
fn validate_doc(kind: ProjectKind, doc: &Value) -> Result<(), AppError> {
    let ok = match kind {
        ProjectKind::Floorplan => doc
            .as_object()
            .is_some_and(|o| o.get("walls").is_some_and(Value::is_array)),
        ProjectKind::Stair => is_stair_doc(doc),
    };
    if !ok {
        return Err(AppError::new(
            ErrorCode::Validation,
            "Project document has an unsupported format.",
        ));
    }
    if doc.to_string().len() > MAX_DOC_BYTES {
        return Err(AppError::new(
            ErrorCode::Validation,
            "Project document is too large.",
        ));
    }
    Ok(())
}

fn not_found(what: &str) -> AppError {
    AppError::new(ErrorCode::NotFound, format!("{what} was not found."))
}

pub fn list(conn: &Connection, kind: Option<ProjectKind>) -> Result<Vec<ProjectSummary>, AppError> {
    repo::list(conn, kind)
}

pub fn get(conn: &Connection, id: &str) -> Result<Project, AppError> {
    repo::get(conn, id)?.ok_or_else(|| not_found("Project"))
}

pub fn create(conn: &Connection, input: ProjectCreate) -> Result<Project, AppError> {
    validate_doc(input.kind, &input.doc)?;
    let id = new_id();
    let now = now_iso();
    repo::insert(
        conn,
        &id,
        input.kind,
        &normalize_name(&input.name, input.kind),
        &input.doc,
        &now,
        &now,
    )?;
    get(conn, &id)
}

pub fn save(conn: &Connection, input: ProjectSave) -> Result<ProjectSummary, AppError> {
    let kind = repo::kind_of(conn, &input.id)?.ok_or_else(|| not_found("Project"))?;
    validate_doc(kind, &input.doc)?;
    let current = repo::summary(conn, &input.id)?.ok_or_else(|| not_found("Project"))?;
    if current.updated_at != input.expected_updated_at {
        return Err(AppError::new(
            ErrorCode::Conflict,
            "This project was changed elsewhere. Reload it before saving again.",
        ));
    }
    let mut next = now_iso();
    if next <= current.updated_at {
        // Same-instant saves must still produce a fresh token.
        next = format!("{}~", current.updated_at);
    }
    repo::update_doc(conn, &input.id, &input.doc, &next)?;
    repo::summary(conn, &input.id)?.ok_or_else(|| not_found("Project"))
}

/// Renaming does not change `updated_at`, so an open editor's save token stays valid.
pub fn rename(conn: &Connection, id: &str, name: &str) -> Result<ProjectSummary, AppError> {
    let kind = repo::kind_of(conn, id)?.ok_or_else(|| not_found("Project"))?;
    repo::update_name(conn, id, &normalize_name(name, kind))?;
    repo::summary(conn, id)?.ok_or_else(|| not_found("Project"))
}

/// New ids for the project and every revision; documents are copied by value.
pub fn duplicate(
    conn: &mut Connection,
    id: &str,
    name: Option<String>,
) -> Result<Project, AppError> {
    let source = get(conn, id)?;
    let revisions = repo::revisions(conn, id)?;
    let new_project_id = new_id();
    let now = now_iso();
    let name = match name.as_deref().map(str::trim) {
        Some(n) if !n.is_empty() => n.to_string(),
        _ => format!("{} copy", source.summary.name),
    };
    let tx = conn.transaction()?;
    repo::insert(
        &tx,
        &new_project_id,
        source.summary.kind,
        &name,
        &source.doc,
        &now,
        &now,
    )?;
    for rev in revisions {
        repo::insert_revision(
            &tx,
            &new_id(),
            &new_project_id,
            &rev.label,
            &rev.doc,
            &rev.saved_at,
        )?;
    }
    tx.commit()?;
    get(conn, &new_project_id)
}

pub fn delete(conn: &Connection, id: &str) -> Result<(), AppError> {
    if repo::delete(conn, id)? == 0 {
        return Err(not_found("Project"));
    }
    Ok(())
}

pub fn revisions_list(conn: &Connection, project_id: &str) -> Result<Vec<Revision>, AppError> {
    if !repo::exists(conn, project_id)? {
        return Err(not_found("Project"));
    }
    repo::revisions(conn, project_id)
}

pub fn revision_create(
    conn: &Connection,
    project_id: &str,
    label: &str,
) -> Result<Revision, AppError> {
    let project = get(conn, project_id)?;
    let n = repo::revision_count(conn, project_id)? + 1;
    let label = match label.trim() {
        "" => format!("Revision {n}"),
        l => l.to_string(),
    };
    let id = new_id();
    repo::insert_revision(conn, &id, project_id, &label, &project.doc, &now_iso())?;
    repo::revision(conn, &id)?.ok_or_else(|| not_found("Revision"))
}

pub fn revision_restore(conn: &Connection, revision_id: &str) -> Result<Project, AppError> {
    let rev = repo::revision(conn, revision_id)?.ok_or_else(|| not_found("Revision"))?;
    let current = repo::summary(conn, &rev.project_id)?.ok_or_else(|| not_found("Project"))?;
    let mut next = now_iso();
    if next <= current.updated_at {
        next = format!("{}~", current.updated_at);
    }
    repo::update_doc(conn, &rev.project_id, &rev.doc, &next)?;
    get(conn, &rev.project_id)
}

fn str_field<'a>(o: &'a Map<String, Value>, k: &str) -> Option<&'a str> {
    o.get(k).and_then(Value::as_str).filter(|s| !s.is_empty())
}

/// Legacy docs stored derived metrics; they are never trusted, so drop them.
fn legacy_doc(project: &Value) -> Option<Value> {
    if !is_stair_doc(project) {
        return None;
    }
    let mut doc = project.as_object()?.clone();
    doc.remove("calculatedMetrics");
    Some(Value::Object(doc))
}

/// Imports the legacy localStorage stair library. Skips invalid rows individually,
/// is idempotent by id, and keeps original timestamps.
pub fn legacy_import_stair_library(
    conn: &mut Connection,
    raw: &Value,
) -> Result<LegacyImportResult, AppError> {
    let mut result = LegacyImportResult {
        imported: 0,
        skipped: 0,
    };
    let Some(projects) = raw
        .as_object()
        .filter(|o| o.get("version") == Some(&Value::from(1)))
        .and_then(|o| o.get("projects"))
        .and_then(Value::as_array)
    else {
        return Ok(result);
    };
    let tx = conn.transaction()?;
    for item in projects {
        let Some(o) = item.as_object() else {
            result.skipped += 1;
            continue;
        };
        let (Some(id), Some(name), Some(created), Some(updated), Some(doc)) = (
            str_field(o, "id"),
            o.get("name").and_then(Value::as_str),
            str_field(o, "createdAt"),
            str_field(o, "updatedAt"),
            o.get("project").and_then(legacy_doc),
        ) else {
            result.skipped += 1;
            continue;
        };
        if repo::exists(&tx, id)? {
            result.skipped += 1;
            continue;
        }
        repo::insert(
            &tx,
            id,
            ProjectKind::Stair,
            &normalize_name(name, ProjectKind::Stair),
            &doc,
            created,
            updated,
        )?;
        for rev in o
            .get("revisions")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let Some(r) = rev.as_object() else { continue };
            let (Some(rid), Some(label), Some(saved), Some(rdoc)) = (
                str_field(r, "id"),
                r.get("label").and_then(Value::as_str),
                str_field(r, "savedAt"),
                r.get("project").and_then(legacy_doc),
            ) else {
                continue;
            };
            if repo::revision_exists(&tx, rid)? {
                continue;
            }
            repo::insert_revision(&tx, rid, id, label, &rdoc, saved)?;
        }
        result.imported += 1;
    }
    tx.commit()?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use serde_json::json;

    fn open() -> (tempfile::TempDir, db::Db) {
        let dir = tempfile::tempdir().unwrap();
        let db = db::open(&dir.path().join("t.db")).unwrap();
        (dir, db)
    }

    fn plan(n: i32) -> Value {
        json!({ "version": 1, "name": "p", "walls": [{ "id": format!("w{n}") }], "openings": [], "furniture": [] })
    }

    fn stair(rise: i32) -> Value {
        json!({ "projectType": "staircase", "units": "imperial", "stairParams": { "totalRise": rise }, "ladderParams": {} })
    }

    fn make(conn: &Connection, kind: ProjectKind, name: &str, doc: Value) -> Project {
        create(
            conn,
            ProjectCreate {
                kind,
                name: name.into(),
                doc,
            },
        )
        .unwrap()
    }

    #[test]
    fn create_defaults_names_and_validates() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        assert_eq!(
            make(&c, ProjectKind::Floorplan, "  ", plan(1)).summary.name,
            "Untitled Floor Plan"
        );
        assert_eq!(
            make(&c, ProjectKind::Stair, "", stair(1)).summary.name,
            "Untitled project"
        );
        assert_eq!(
            make(&c, ProjectKind::Stair, "  Entry  ", stair(1))
                .summary
                .name,
            "Entry"
        );
        let bad = create(
            &c,
            ProjectCreate {
                kind: ProjectKind::Stair,
                name: "x".into(),
                doc: json!({ "walls": [] }),
            },
        );
        assert_eq!(bad.unwrap_err().code, ErrorCode::Validation);
    }

    #[test]
    fn list_filters_and_sorts_by_updated_desc() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        let a = make(&c, ProjectKind::Floorplan, "a", plan(1));
        let b = make(&c, ProjectKind::Stair, "b", stair(1));
        save(
            &c,
            ProjectSave {
                id: a.summary.id.clone(),
                doc: plan(2),
                expected_updated_at: a.summary.updated_at.clone(),
            },
        )
        .unwrap();
        let all = list(&c, None).unwrap();
        assert_eq!(all[0].id, a.summary.id);
        assert_eq!(all[1].id, b.summary.id);
        assert_eq!(list(&c, Some(ProjectKind::Stair)).unwrap().len(), 1);
    }

    #[test]
    fn save_uses_concurrency_token() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        let p = make(&c, ProjectKind::Floorplan, "a", plan(1));
        let saved = save(
            &c,
            ProjectSave {
                id: p.summary.id.clone(),
                doc: plan(2),
                expected_updated_at: p.summary.updated_at.clone(),
            },
        )
        .unwrap();
        assert_ne!(saved.updated_at, p.summary.updated_at);
        let stale = save(
            &c,
            ProjectSave {
                id: p.summary.id.clone(),
                doc: plan(3),
                expected_updated_at: p.summary.updated_at.clone(),
            },
        );
        assert_eq!(stale.unwrap_err().code, ErrorCode::Conflict);
        assert_eq!(get(&c, &p.summary.id).unwrap().doc, plan(2));
        let missing = save(
            &c,
            ProjectSave {
                id: "nope".into(),
                doc: plan(1),
                expected_updated_at: "x".into(),
            },
        );
        assert_eq!(missing.unwrap_err().code, ErrorCode::NotFound);
    }

    #[test]
    fn rename_keeps_token() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        let p = make(&c, ProjectKind::Stair, "a", stair(1));
        let r = rename(&c, &p.summary.id, "  b ").unwrap();
        assert_eq!(r.name, "b");
        assert_eq!(r.updated_at, p.summary.updated_at);
        assert_eq!(
            rename(&c, &p.summary.id, "").unwrap().name,
            "Untitled project"
        );
    }

    #[test]
    fn revisions_create_label_and_restore() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        let p = make(&c, ProjectKind::Stair, "a", stair(10));
        let id = p.summary.id.clone();
        assert_eq!(revision_create(&c, &id, " ").unwrap().label, "Revision 1");
        let r2 = revision_create(&c, &id, "Mine").unwrap();
        assert_eq!(r2.label, "Mine");
        let first = revisions_list(&c, &id).unwrap()[0].clone();
        save(
            &c,
            ProjectSave {
                id: id.clone(),
                doc: stair(99),
                expected_updated_at: p.summary.updated_at.clone(),
            },
        )
        .unwrap();
        let restored = revision_restore(&c, &first.id).unwrap();
        assert_eq!(restored.doc, stair(10));
        assert_eq!(restored.summary.revision_count, 2);
        assert_eq!(
            revision_restore(&c, "nope").unwrap_err().code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn duplicate_gets_new_ids_and_independent_docs() {
        let (_d, db) = open();
        let mut c = db.conn.lock().unwrap();
        let p = make(&c, ProjectKind::Stair, "Entry", stair(10));
        let rev = revision_create(&c, &p.summary.id, "r").unwrap();
        let copy = duplicate(&mut c, &p.summary.id, None).unwrap();
        assert_eq!(copy.summary.name, "Entry copy");
        assert_ne!(copy.summary.id, p.summary.id);
        let copy_revs = revisions_list(&c, &copy.summary.id).unwrap();
        assert_eq!(copy_revs.len(), 1);
        assert_ne!(copy_revs[0].id, rev.id);
        let named = duplicate(&mut c, &p.summary.id, Some("Option B".into())).unwrap();
        assert_eq!(named.summary.name, "Option B");
        save(
            &c,
            ProjectSave {
                id: copy.summary.id.clone(),
                doc: stair(77),
                expected_updated_at: copy.summary.updated_at,
            },
        )
        .unwrap();
        assert_eq!(get(&c, &p.summary.id).unwrap().doc, stair(10));
    }

    #[test]
    fn delete_cascades_revisions_and_inspections() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        let p = make(&c, ProjectKind::Stair, "a", stair(1));
        revision_create(&c, &p.summary.id, "r").unwrap();
        c.execute(
            "INSERT INTO inspections VALUES ('i1', ?1, 'n', 't', 'me', 'x', 'pass', '[]')",
            [&p.summary.id],
        )
        .unwrap();
        delete(&c, &p.summary.id).unwrap();
        for table in ["revisions", "inspections"] {
            let n: i64 = c
                .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
                .unwrap();
            assert_eq!(n, 0, "{table}");
        }
        assert_eq!(
            delete(&c, &p.summary.id).unwrap_err().code,
            ErrorCode::NotFound
        );
    }

    #[test]
    fn legacy_import_skips_corrupt_rows_and_is_idempotent() {
        let (_d, db) = open();
        let mut c = db.conn.lock().unwrap();
        let mut good = stair(5);
        good["calculatedMetrics"] = json!({ "x": 1 });
        let raw = json!({
            "version": 1,
            "projects": [
                { "id": "p1", "name": "Old", "createdAt": "2024-01-01T00:00:00.000Z", "updatedAt": "2024-02-01T00:00:00.000Z",
                  "project": good,
                  "revisions": [
                    { "id": "r1", "label": "L", "savedAt": "2024-01-15T00:00:00.000Z", "project": good },
                    { "id": "r2", "label": "bad", "savedAt": "2024-01-16T00:00:00.000Z", "project": { "nope": true } }
                  ] },
                { "id": "p2", "name": "Broken", "createdAt": "x", "updatedAt": "y", "project": { "projectType": "boat" }, "revisions": [] },
                "garbage"
            ]
        });
        let r = legacy_import_stair_library(&mut c, &raw).unwrap();
        assert_eq!((r.imported, r.skipped), (1, 2));
        let p = get(&c, "p1").unwrap();
        assert_eq!(p.summary.updated_at, "2024-02-01T00:00:00.000Z");
        assert!(p.doc.get("calculatedMetrics").is_none());
        assert_eq!(p.summary.revision_count, 1);
        let again = legacy_import_stair_library(&mut c, &raw).unwrap();
        assert_eq!((again.imported, again.skipped), (0, 3));
        assert_eq!(list(&c, None).unwrap().len(), 1);
        assert_eq!(
            legacy_import_stair_library(&mut c, &json!("junk"))
                .unwrap()
                .imported,
            0
        );
    }
}
