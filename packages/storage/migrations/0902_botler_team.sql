-- pibot:compatible
-- Independent of personal work and its approvals. Scope includes the current owner pairing.
CREATE TABLE IF NOT EXISTS botler_team_config (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), config TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS botler_team_usage (
  day TEXT PRIMARY KEY, calls INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS botler_team_events (
  scope TEXT NOT NULL, event TEXT NOT NULL, PRIMARY KEY(scope,event)
);
CREATE TABLE IF NOT EXISTS botler_team_drafts (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, revision INTEGER NOT NULL,
  expires INTEGER NOT NULL, card TEXT, body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS botler_team_expiry ON botler_team_drafts(expires);
CREATE TABLE IF NOT EXISTS botler_team_decisions (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, shared INTEGER NOT NULL,
  topic TEXT NOT NULL, decision TEXT NOT NULL, reason TEXT NOT NULL,
  source TEXT NOT NULL, author TEXT NOT NULL, confirmed TEXT NOT NULL,
  version INTEGER NOT NULL, previous TEXT UNIQUE REFERENCES botler_team_decisions(id),
  invalidated TEXT, successor TEXT
);
CREATE INDEX IF NOT EXISTS botler_team_history ON botler_team_decisions(scope,confirmed DESC);
CREATE TABLE IF NOT EXISTS botler_team_tasks (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, shared INTEGER NOT NULL,
  source_shared INTEGER NOT NULL,
  assignee TEXT NOT NULL, name TEXT NOT NULL, deliverable TEXT NOT NULL, due TEXT,
  source TEXT NOT NULL, author TEXT NOT NULL, updated TEXT NOT NULL,
  listed INTEGER NOT NULL DEFAULT 1, state TEXT NOT NULL, revision INTEGER NOT NULL, card TEXT, obstacle TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS botler_team_progress ON botler_team_tasks(scope,updated DESC);
CREATE TABLE IF NOT EXISTS botler_team_delivery (
  id TEXT PRIMARY KEY, task TEXT NOT NULL REFERENCES botler_team_tasks(id),
  revision INTEGER NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
  receipt TEXT, attempted INTEGER NOT NULL, UNIQUE(task,revision,kind)
);
