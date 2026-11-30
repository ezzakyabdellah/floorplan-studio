pub mod ai_log_repo;
pub mod inspections_repo;
pub mod projects_repo;
use crate::error::{AppError, ErrorCode};
use rusqlite::Connection;
use rusqlite_migration::{Migrations, M};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

pub struct Db {
    pub conn: Mutex<Connection>,
    pub path: PathBuf,
}

fn migrations() -> &'static Migrations<'static> {
    static CELL: OnceLock<Migrations<'static>> = OnceLock::new();
    CELL.get_or_init(|| Migrations::new(vec![M::up(include_str!("migrations/0001_init.sql"))]))
}

/// Opens the database, enables WAL + foreign keys, and applies pending migrations
/// (rusqlite_migration runs them in a transaction).
pub fn open(path: &Path) -> Result<Db, AppError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    migrations()
        .to_latest(&mut conn)
        .map_err(|e| AppError::new(ErrorCode::Storage, format!("Migration failed: {e}")))?;
    Ok(Db {
        conn: Mutex::new(conn),
        path: path.to_path_buf(),
    })
}

pub fn schema_version(conn: &Connection) -> Result<u32, AppError> {
    Ok(conn.pragma_query_value(None, "user_version", |r| r.get(0))?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_temp_db_and_is_idempotent() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.db");
        let db = open(&path).unwrap();
        assert_eq!(schema_version(&db.conn.lock().unwrap()).unwrap(), 1);
        drop(db);
        let db = open(&path).unwrap();
        let conn = db.conn.lock().unwrap();
        assert_eq!(schema_version(&conn).unwrap(), 1);
        let n: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('projects','revisions','inspections','settings','ai_log')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 5);
        let fk: i64 = conn
            .pragma_query_value(None, "foreign_keys", |r| r.get(0))
            .unwrap();
        assert_eq!(fk, 1);
    }

    #[test]
    fn rejects_bad_kind() {
        let dir = tempfile::tempdir().unwrap();
        let db = open(&dir.path().join("t.db")).unwrap();
        let conn = db.conn.lock().unwrap();
        let r = conn.execute(
            "INSERT INTO projects VALUES ('a','bogus','n','{}',1,'x','x')",
            [],
        );
        assert!(r.is_err());
    }
}
