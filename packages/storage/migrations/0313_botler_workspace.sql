-- New activity kinds cannot be read by the 0.0.8 strict activity schema.
ALTER TABLE botler_work ADD COLUMN scenario TEXT;
ALTER TABLE botler_work ADD COLUMN approved INTEGER NOT NULL DEFAULT 0;
ALTER TABLE botler_work ADD COLUMN snoozed_until TEXT;
ALTER TABLE botler_work ADD COLUMN topic_id TEXT;
CREATE INDEX botler_work_topic ON botler_work(topic_id);
CREATE TABLE botler_material (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK(kind IN ('project','meeting')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX botler_material_kind ON botler_material(kind,seq DESC);
CREATE UNIQUE INDEX botler_project_title ON botler_material(title) WHERE kind='project';
ALTER TABLE botler_evidence ADD COLUMN meeting_id TEXT REFERENCES botler_material(id) ON DELETE SET NULL;
CREATE INDEX botler_meeting_evidence ON botler_evidence(meeting_id);
CREATE TABLE botler_simulation (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  moment TEXT NOT NULL,
  language TEXT NOT NULL
);
