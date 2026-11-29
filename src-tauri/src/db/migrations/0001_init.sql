CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('floorplan','stair')),
  name TEXT NOT NULL,
  doc_json TEXT NOT NULL,
  doc_version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE revisions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  doc_json TEXT NOT NULL,
  doc_version INTEGER NOT NULL,
  saved_at TEXT NOT NULL
);
CREATE INDEX idx_revisions_project ON revisions(project_id, saved_at);

CREATE TABLE inspections (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  project_name TEXT NOT NULL,
  project_type TEXT NOT NULL,
  inspector TEXT NOT NULL,
  inspected_at TEXT NOT NULL,
  overall TEXT NOT NULL CHECK (overall IN ('pass','fail','incomplete')),
  items_json TEXT NOT NULL
);
CREATE INDEX idx_inspections_project ON inspections(project_id);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);

CREATE TABLE ai_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  operation TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('output','error')),
  output TEXT,
  error TEXT
);
