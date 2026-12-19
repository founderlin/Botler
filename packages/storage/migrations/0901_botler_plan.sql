-- Botler's scheduling data is local to this fork. The upstream already uses 0315–0322.
CREATE TABLE botler_availability (
  demo INTEGER NOT NULL CHECK(demo IN (0,1)),
  day TEXT NOT NULL,
  version INTEGER NOT NULL,
  windows TEXT NOT NULL,
  PRIMARY KEY(demo,day)
);
CREATE TABLE botler_estimate (
  work_id TEXT PRIMARY KEY REFERENCES botler_work(id) ON DELETE CASCADE,
  minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 720)
);
CREATE TABLE botler_block (
  work_id TEXT PRIMARY KEY REFERENCES botler_work(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('manual','calendar')),
  owner_key TEXT,
  calendar_id TEXT,
  event_id TEXT,
  marker TEXT NOT NULL UNIQUE,
  CHECK(start_min >= 0 AND start_min < end_min AND end_min <= 1440)
);
CREATE INDEX botler_block_day ON botler_block(day,start_min);
-- Save each approval before issuing an external request. Never replay an ambiguous write.
CREATE TABLE botler_approval (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES botler_work(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('unknown','verified','manual','cancelled','rejected')),
  owner_key TEXT,
  calendar_id TEXT,
  marker TEXT NOT NULL,
  event_id TEXT,
  at TEXT NOT NULL
);
CREATE UNIQUE INDEX botler_unverified ON botler_approval(work_id) WHERE state='unknown';
CREATE INDEX botler_approval_day ON botler_approval(day,state);
CREATE TRIGGER botler_release_manual AFTER UPDATE OF status ON botler_work
WHEN NEW.status IN ('done','paused') AND NEW.status != OLD.status
BEGIN
  DELETE FROM botler_block WHERE work_id=NEW.id AND mode='manual';
END;
