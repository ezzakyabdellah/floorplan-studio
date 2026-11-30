use crate::db::{inspections_repo as repo, projects_repo};
use crate::error::{AppError, ErrorCode};
use crate::models::inspection::{
    InspectionAnswer, InspectionItem, InspectionOverall, InspectionRecord, InspectionSave,
};
use crate::models::project::LegacyImportResult;
use rusqlite::Connection;
use serde_json::Value;

const MAX_NOTE_CHARS: usize = 1000;
/// Newest records kept per project (legacy cap).
pub const KEEP_PER_PROJECT: u32 = 50;

const LADDER_IDS: [&str; 8] = [
    "rails", "rungs", "labels", "surface", "setup", "access", "area", "load",
];
const STAIR_IDS: [&str; 6] = [
    "treads",
    "handrail",
    "surface",
    "openings",
    "structure",
    "clearance",
];

fn checklist_ids(project_type: &str) -> Option<&'static [&'static str]> {
    match project_type {
        "ladder" => Some(&LADDER_IDS),
        "staircase" => Some(&STAIR_IDS),
        _ => None,
    }
}

/// any fail -> fail; else any unchecked, or no pass at all -> incomplete; else pass.
pub fn outcome(items: &[InspectionItem]) -> InspectionOverall {
    if items.iter().any(|i| i.answer == InspectionAnswer::Fail) {
        InspectionOverall::Fail
    } else if items
        .iter()
        .any(|i| i.answer == InspectionAnswer::Unchecked)
        || !items.iter().any(|i| i.answer == InspectionAnswer::Pass)
    {
        InspectionOverall::Incomplete
    } else {
        InspectionOverall::Pass
    }
}

fn invalid(message: &str) -> AppError {
    AppError::new(ErrorCode::Validation, message)
}

/// Validates against the checklist for the record's own project type and recomputes `overall`.
fn normalize(mut record: InspectionRecord) -> Result<InspectionRecord, AppError> {
    let ids = checklist_ids(&record.project_type)
        .ok_or_else(|| invalid("Inspection project type must be staircase or ladder."))?;
    record.inspector = record.inspector.trim().to_string();
    if record.inspector.is_empty() {
        return Err(invalid("Enter the inspector name before saving."));
    }
    if record.id.trim().is_empty() || record.inspected_at.trim().is_empty() {
        return Err(invalid("Inspection record is incomplete."));
    }
    let mut want: Vec<&str> = ids.to_vec();
    let mut have: Vec<&str> = record.items.iter().map(|i| i.id.as_str()).collect();
    want.sort_unstable();
    have.sort_unstable();
    if want != have {
        return Err(invalid(
            "Inspection items do not match the checklist for this project type.",
        ));
    }
    if record
        .items
        .iter()
        .any(|i| i.note.chars().count() > MAX_NOTE_CHARS)
    {
        return Err(invalid(
            "Inspection notes must be 1000 characters or fewer.",
        ));
    }
    record.overall = outcome(&record.items);
    Ok(record)
}

pub fn list(
    conn: &Connection,
    project_id: Option<&str>,
) -> Result<Vec<InspectionRecord>, AppError> {
    repo::list(conn, project_id)
}

pub fn save(conn: &Connection, input: InspectionSave) -> Result<InspectionRecord, AppError> {
    if !projects_repo::exists(conn, &input.project_id)? {
        return Err(AppError::new(ErrorCode::NotFound, "Project was not found."));
    }
    let record = normalize(input.record)?;
    if repo::exists(conn, &record.id)? {
        return Err(AppError::new(
            ErrorCode::Conflict,
            "This inspection was already saved.",
        ));
    }
    repo::insert(conn, Some(&input.project_id), &record)?;
    repo::prune(conn, Some(&input.project_id), KEEP_PER_PROJECT)?;
    Ok(record)
}

pub fn delete(conn: &Connection, id: &str) -> Result<(), AppError> {
    if repo::delete(conn, id)? == 0 {
        return Err(AppError::new(
            ErrorCode::NotFound,
            "Inspection was not found.",
        ));
    }
    Ok(())
}

/// Legacy localStorage array -> unlinked records (idempotent by id). Invalid entries are skipped.
pub fn legacy_import(conn: &mut Connection, raw: &Value) -> Result<LegacyImportResult, AppError> {
    let mut result = LegacyImportResult {
        imported: 0,
        skipped: 0,
    };
    let Some(entries) = raw.as_array() else {
        return Ok(result);
    };
    let tx = conn.transaction()?;
    for entry in entries.iter().take(KEEP_PER_PROJECT as usize) {
        let record = serde_json::from_value::<InspectionRecord>(entry.clone())
            .ok()
            .and_then(|r| normalize(r).ok());
        match record {
            Some(r) if !repo::exists(&tx, &r.id)? => {
                repo::insert(&tx, None, &r)?;
                result.imported += 1;
            }
            _ => result.skipped += 1,
        }
    }
    repo::prune(&tx, None, KEEP_PER_PROJECT)?;
    tx.commit()?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;
    use crate::models::project::{ProjectCreate, ProjectKind};
    use crate::services::projects;
    use serde_json::json;

    fn open() -> (tempfile::TempDir, db::Db) {
        let dir = tempfile::tempdir().unwrap();
        let db = db::open(&dir.path().join("t.db")).unwrap();
        (dir, db)
    }

    fn project(conn: &Connection) -> String {
        let doc = json!({ "projectType": "staircase", "units": "imperial", "stairParams": {}, "ladderParams": {} });
        projects::create(
            conn,
            ProjectCreate {
                kind: ProjectKind::Stair,
                name: "S".into(),
                doc,
            },
        )
        .unwrap()
        .summary
        .id
    }

    fn items(project_type: &str, answer: &str) -> Value {
        let ids: &[&str] = if project_type == "ladder" {
            &LADDER_IDS
        } else {
            &STAIR_IDS
        };
        Value::Array(ids.iter().map(|id| json!({ "id": id, "label": "L", "citation": "C", "answer": answer, "note": "" })).collect())
    }

    fn record(id: &str, project_type: &str, answer: &str, at: &str) -> InspectionRecord {
        serde_json::from_value(json!({
            "id": id, "projectName": "P", "projectType": project_type, "inspector": "  Sam  ",
            "inspectedAt": at, "items": items(project_type, answer), "overall": "pass"
        }))
        .unwrap()
    }

    fn save_rec(
        conn: &Connection,
        pid: &str,
        r: InspectionRecord,
    ) -> Result<InspectionRecord, AppError> {
        save(
            conn,
            InspectionSave {
                project_id: pid.into(),
                record: r,
            },
        )
    }

    #[test]
    fn outcome_truth_table() {
        use InspectionAnswer::*;
        let mk = |answers: &[InspectionAnswer]| -> Vec<InspectionItem> {
            answers
                .iter()
                .enumerate()
                .map(|(i, a)| InspectionItem {
                    id: i.to_string(),
                    label: String::new(),
                    citation: String::new(),
                    answer: *a,
                    note: String::new(),
                })
                .collect()
        };
        assert_eq!(outcome(&mk(&[Pass, Pass])), InspectionOverall::Pass);
        assert_eq!(outcome(&mk(&[Pass, Na])), InspectionOverall::Pass);
        assert_eq!(
            outcome(&mk(&[Pass, Fail, Unchecked])),
            InspectionOverall::Fail
        );
        assert_eq!(
            outcome(&mk(&[Pass, Unchecked])),
            InspectionOverall::Incomplete
        );
        assert_eq!(outcome(&mk(&[Na, Na])), InspectionOverall::Incomplete);
        assert_eq!(outcome(&mk(&[])), InspectionOverall::Incomplete);
    }

    #[test]
    fn a_tampered_overall_is_overwritten_and_the_inspector_trimmed() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        let pid = project(&c);
        // The client claims "pass" while every item is unchecked.
        let saved = save_rec(
            &c,
            &pid,
            record("a", "staircase", "unchecked", "2026-01-01T00:00:00Z"),
        )
        .unwrap();
        assert_eq!(saved.overall, InspectionOverall::Incomplete);
        assert_eq!(saved.inspector, "Sam");
        assert_eq!(
            list(&c, Some(&pid)).unwrap()[0].overall,
            InspectionOverall::Incomplete
        );
        let passing = save_rec(
            &c,
            &pid,
            record("b", "ladder", "pass", "2026-01-02T00:00:00Z"),
        )
        .unwrap();
        assert_eq!(passing.overall, InspectionOverall::Pass);
    }

    #[test]
    fn rejects_bad_records() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        let pid = project(&c);
        let base = || record("a", "staircase", "pass", "2026-01-01T00:00:00Z");
        let mut r = base();
        r.inspector = "   ".into();
        assert_eq!(
            save_rec(&c, &pid, r).unwrap_err().code,
            ErrorCode::Validation
        );
        let mut r = base();
        r.items.pop();
        assert_eq!(
            save_rec(&c, &pid, r).unwrap_err().code,
            ErrorCode::Validation
        );
        // A ladder checklist under a staircase type.
        let mut r = base();
        r.items = record("x", "ladder", "pass", "2026-01-01T00:00:00Z").items;
        assert_eq!(
            save_rec(&c, &pid, r).unwrap_err().code,
            ErrorCode::Validation
        );
        let mut r = base();
        r.items[0].note = "x".repeat(1001);
        assert_eq!(
            save_rec(&c, &pid, r).unwrap_err().code,
            ErrorCode::Validation
        );
        let mut r = base();
        r.project_type = "escalator".into();
        assert_eq!(
            save_rec(&c, &pid, r).unwrap_err().code,
            ErrorCode::Validation
        );
        assert_eq!(
            save_rec(&c, "nope", base()).unwrap_err().code,
            ErrorCode::NotFound
        );
        save_rec(&c, &pid, base()).unwrap();
        assert_eq!(
            save_rec(&c, &pid, base()).unwrap_err().code,
            ErrorCode::Conflict
        );
    }

    #[test]
    fn lists_newest_first_keeps_50_per_project_and_deletes() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        let pid = project(&c);
        let other = project(&c);
        for n in 0..52 {
            let at = format!("2026-02-{:02}T00:00:00Z", n % 28 + 1);
            save_rec(&c, &pid, record(&format!("r{n}"), "staircase", "pass", &at)).unwrap();
        }
        save_rec(
            &c,
            &other,
            record("o", "staircase", "pass", "2026-01-01T00:00:00Z"),
        )
        .unwrap();
        let listed = list(&c, Some(&pid)).unwrap();
        assert_eq!(listed.len(), 50);
        assert!(listed
            .windows(2)
            .all(|w| w[0].inspected_at >= w[1].inspected_at));
        assert_eq!(list(&c, Some(&other)).unwrap().len(), 1);
        delete(&c, "o").unwrap();
        assert_eq!(delete(&c, "o").unwrap_err().code, ErrorCode::NotFound);
        assert!(list(&c, Some(&other)).unwrap().is_empty());
    }

    #[test]
    fn deleting_a_project_cascades_to_its_inspections() {
        let (_d, db) = open();
        let c = db.conn.lock().unwrap();
        let pid = project(&c);
        save_rec(
            &c,
            &pid,
            record("a", "staircase", "pass", "2026-01-01T00:00:00Z"),
        )
        .unwrap();
        projects::delete(&c, &pid).unwrap();
        let n: i64 = c
            .query_row("SELECT COUNT(*) FROM inspections", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn legacy_import_is_idempotent_unlinked_and_recomputes_overall() {
        let (_d, db) = open();
        let mut c = db.conn.lock().unwrap();
        let good = json!({ "id": "l1", "projectName": "Old", "projectType": "ladder", "inspector": "Kim",
            "inspectedAt": "2025-05-05T10:00:00.000Z", "items": items("ladder", "fail"), "overall": "pass" });
        let raw = json!([good, { "id": "bad" }, "junk"]);
        let r = legacy_import(&mut c, &raw).unwrap();
        assert_eq!((r.imported, r.skipped), (1, 2));
        let listed = list(&c, None).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].overall, InspectionOverall::Fail);
        let again = legacy_import(&mut c, &raw).unwrap();
        assert_eq!((again.imported, again.skipped), (0, 3));
        assert_eq!(legacy_import(&mut c, &json!("junk")).unwrap().imported, 0);
    }
}
