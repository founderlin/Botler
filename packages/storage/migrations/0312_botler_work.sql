-- pibot:compatible
CREATE TABLE botler_work (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  fields TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'decision', 'review', 'waiting', 'paused', 'done')),
  paused_from TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  demo INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX botler_work_filter ON botler_work(demo, status, seq DESC);

CREATE TABLE botler_dependency (
  work_id TEXT PRIMARY KEY REFERENCES botler_work(id),
  description TEXT NOT NULL,
  confirmed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE botler_draft (
  work_id TEXT NOT NULL REFERENCES botler_work(id),
  version INTEGER NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY(work_id, version)
);
CREATE TABLE botler_grant (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES botler_work(id),
  revoked_at TEXT
);
CREATE TABLE botler_evidence (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES botler_work(id),
  grant_id TEXT NOT NULL REFERENCES botler_grant(id),
  source TEXT NOT NULL,
  body TEXT
);
CREATE INDEX botler_evidence_work ON botler_evidence(work_id);
CREATE TABLE botler_decision (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id TEXT NOT NULL REFERENCES botler_work(id),
  work_version INTEGER NOT NULL,
  action TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE botler_watch (
  work_id TEXT PRIMARY KEY REFERENCES botler_work(id),
  cycle INTEGER NOT NULL DEFAULT 1,
  next_at TEXT
);
CREATE INDEX botler_watch_due ON botler_watch(next_at) WHERE next_at IS NOT NULL;
CREATE TABLE botler_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_id TEXT NOT NULL REFERENCES botler_work(id),
  kind TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX botler_activity_work ON botler_activity(work_id, id DESC);
CREATE TABLE botler_inbox (
  operation_id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES botler_work(id)
);
CREATE TABLE botler_outbox (
  work_id TEXT NOT NULL REFERENCES botler_work(id),
  cycle INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK(reason IN ('latest_action', 'deadline')),
  at TEXT NOT NULL,
  cleared_at TEXT,
  PRIMARY KEY(work_id, cycle, reason)
);
CREATE INDEX botler_outbox_pending ON botler_outbox(work_id) WHERE cleared_at IS NULL;
