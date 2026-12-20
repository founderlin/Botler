import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { z } from "zod";
import { type Draft, draft, type Entry, entry, Problem } from "../protocol/index.ts";

export function uid() {
  return randomUUID().replaceAll("-", "").slice(0, 10);
}
export function day(now = Date.now()) {
  return new Date(now + 8 * 3600000).toISOString().slice(0, 10);
}
export class Store {
  private db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000");
    const version = Number(this.db.prepare("PRAGMA user_version").get()?.user_version);
    if (version > 1) throw new Problem("invalid");
    if (version === 0)
      this.db.exec(
        "BEGIN IMMEDIATE;" +
          "CREATE TABLE kv(k TEXT PRIMARY KEY,v TEXT NOT NULL);" +
          "CREATE TABLE records(scope TEXT,id TEXT,created INTEGER,data TEXT NOT NULL,PRIMARY KEY(scope,id));" +
          "CREATE INDEX recent ON records(scope,created DESC);" +
          "CREATE TABLE draft(scope TEXT,id TEXT,created INTEGER,data TEXT NOT NULL,PRIMARY KEY(scope,id));" +
          "CREATE TABLE events(scope TEXT,id TEXT,at INTEGER,PRIMARY KEY(scope,id));" +
          "CREATE INDEX event_time ON events(at);" +
          "CREATE TABLE audit(at INTEGER,kind TEXT,ref TEXT);" +
          "CREATE INDEX audit_time ON audit(kind,at);PRAGMA user_version=1;COMMIT",
      );
    // An interrupted POST may already have succeeded. Never replay it on startup.
    this.db.exec(
      "UPDATE records SET data=json_set(data,'$.delivery','unknown') WHERE json_extract(data,'$.delivery')='sending';" +
        "UPDATE records SET data=json_set(data,'$.reminder.state','unknown') WHERE json_extract(data,'$.reminder.state')='sending';",
    );
  }
  close() {
    this.db.close();
  }
  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const value = fn();
      this.db.exec("COMMIT");
      return value;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }
  get<T>(key: string, schema: z.ZodType<T>): T | undefined {
    const row = this.db.prepare("SELECT v FROM kv WHERE k=?").get(key);
    if (row) return schema.parse(JSON.parse(String(row.v)));
  }
  put(key: string, data: unknown) {
    if (data === undefined) {
      this.db.prepare("DELETE FROM kv WHERE k=?").run(key);
      return;
    }
    this.db.prepare("INSERT OR REPLACE INTO kv VALUES(?,?)").run(key, JSON.stringify(data));
  }
  savedFiles<T>(project: string, schema: z.ZodType<T>, page: number, size = 20) {
    const rows = this.db
      .prepare("SELECT v FROM kv WHERE k GLOB ? ORDER BY rowid DESC LIMIT ? OFFSET ?")
      .all(`file:${project}:*`, size + 1, (page - 1) * size);
    return {
      items: rows.slice(0, size).map((row) => schema.parse(JSON.parse(String(row.v)))),
      more: rows.length > size,
      page,
    };
  }
  audit(kind: string, ref = "", at = Date.now()) {
    this.db.prepare("INSERT INTO audit VALUES(?,?,?)").run(at, kind, ref);
  }
  usage(now = Date.now()) {
    const start = Date.parse(`${day(now)}T00:00:00+08:00`);
    return Number(
      this.db
        .prepare("SELECT count(*) total FROM audit WHERE kind='inference' AND at>=? AND at<?")
        .get(start, start + 86400000)?.total,
    );
  }
  seen(key: string, id: string, now = Date.now()) {
    return !this.db.prepare("INSERT OR IGNORE INTO events VALUES(?,?,?)").run(key, id, now).changes;
  }
  clean(now = Date.now()) {
    this.db
      .prepare(
        "DELETE FROM kv WHERE (k GLOB 'linkGroup:*' OR k GLOB 'fileOffer:*') AND json_extract(v,'$.expires')<=?",
      )
      .run(now);
    this.db.prepare("DELETE FROM draft WHERE created<?").run(now - 1800000);
    this.db.prepare("DELETE FROM events WHERE at<?").run(now - 7 * 86400000);
  }
  save(key: string, item: Entry) {
    const data = entry.parse(item);
    this.db
      .prepare("INSERT OR REPLACE INTO records VALUES(?,?,?,?)")
      .run(key, item.id, item.created, JSON.stringify(data));
  }
  lookup(key: string, id: string) {
    const row = this.db.prepare("SELECT data FROM records WHERE scope=? AND id=?").get(key, id);
    return row ? entry.parse(JSON.parse(String(row.data))) : undefined;
  }
  list(
    key: string,
    count = 100,
    offset = 0,
    kind: "all" | "task" | "decision" = "all",
    sharedOnly = false,
    filter: "all" | "late" | "waiting" | "current" = "all",
  ) {
    return this.db
      .prepare(
        "SELECT data FROM records WHERE scope=? AND (?='all' OR json_extract(data,'$.type')=?) " +
          "AND (?=0 OR json_extract(data,'$.shared')=1) AND ( ?='all' OR (?='late' AND json_extract(data,'$.due')<? AND json_extract(data,'$.status')!='done') OR " +
          "(?='waiting' AND json_extract(data,'$.status') IN ('pending','notified')) OR (?='current' AND json_extract(data,'$.archived')=0)) " +
          "ORDER BY created DESC,rowid DESC LIMIT ? OFFSET ?",
      )
      .all(key, kind, kind, Number(sharedOnly), filter, filter, day(), filter, filter, count, offset)
      .map((row) => entry.parse(JSON.parse(String(row.data))));
  }
  stage(key: string, d: Draft) {
    this.db
      .prepare("INSERT OR REPLACE INTO draft VALUES(?,?,?,?)")
      .run(key, d.id, d.created, JSON.stringify(draft.parse(d)));
  }
  preview(key: string, id: string) {
    const row = this.db.prepare("SELECT data FROM draft WHERE scope=? AND id=?").get(key, id);
    return row ? draft.parse(JSON.parse(String(row.data))) : undefined;
  }
  discard(key: string, id: string) {
    this.db.prepare("DELETE FROM draft WHERE scope=? AND id=?").run(key, id);
  }
}
