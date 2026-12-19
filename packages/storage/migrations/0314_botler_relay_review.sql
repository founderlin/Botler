-- Old reminders are history, never replay them on upgrade.
ALTER TABLE botler_work ADD COLUMN review_key TEXT;
CREATE UNIQUE INDEX botler_review_key ON botler_work(review_key) WHERE review_key IS NOT NULL;
CREATE TABLE botler_route (
  work_id TEXT PRIMARY KEY REFERENCES botler_work(id),
  target TEXT NOT NULL,
  primary_end TEXT NOT NULL CHECK(primary_end IN ('desktop','feishu')),
  token TEXT NOT NULL UNIQUE
);
ALTER TABLE botler_outbox ADD COLUMN destination TEXT;
ALTER TABLE botler_outbox ADD COLUMN token TEXT;
ALTER TABLE botler_outbox ADD COLUMN work_version INTEGER;
ALTER TABLE botler_outbox ADD COLUMN delivery TEXT;
ALTER TABLE botler_outbox ADD COLUMN receipt TEXT;
ALTER TABLE botler_outbox ADD COLUMN attempted_at TEXT;
CREATE INDEX botler_delivery_queue ON botler_outbox(at) WHERE delivery='queued' AND cleared_at IS NULL;
