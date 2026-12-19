import { randomBytes, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { type TeamConfig, type TeamState, teamConfig } from "@pibot/botler-contract";
import { transaction } from "@pibot/storage";
import { z } from "zod";

const field = z.string().trim().max(300);
export const dueTime = z.iso
  .datetime({ local: true, precision: -1 })
  .refine((v) => v.length === 16)
  .nullable();
const item = z.strictObject({ deliverable: field, name: z.string().trim().max(80), due: dueTime });
export const analysis = z.strictObject({
  summary: field,
  pending: field,
  topic: field,
  decision: field,
  reason: field,
  tasks: z.array(item).max(4),
});
export const draftBody = analysis
  .omit({ tasks: true })
  .extend({ ...item.shape, name: z.string().max(200) })
  .extend({
    source: z.string().max(1400),
    shared: z.boolean(),
    assignee: z.string(),
    picked: z.boolean(),
    remember: z.boolean(),
    create: z.boolean(),
    notify: z.boolean(),
    replaces: z.string(),
    expire: z.boolean(),
    follow: z.string(),
    expected: z.number(),
  });
export type DraftBody = z.infer<typeof draftBody>;
export type Draft = { id: string; revision: number; card: string | null; body: DraftBody };
export type Task = {
  id: string;
  shared: number;
  source_shared: number;
  listed: number;
  assignee: string;
  name: string;
  deliverable: string;
  due: string | null;
  source: string;
  state: TeamState;
  revision: number;
  card: string | null;
  obstacle: string;
  delivery?: string;
};
export type Decision = {
  id: string;
  shared: number;
  topic: string;
  decision: string;
  reason: string;
  source: string;
  author: string;
  confirmed: string;
  version: number;
  previous: string | null;
  invalidated: string | null;
  successor: string | null;
};
const shortId = () => randomBytes(6).toString("hex");
export const localTime = (at = Date.now()) => new Date(at + 28800000).toISOString().slice(0, 16);
const today = () => localTime().slice(0, 10);

export class TeamStore {
  constructor(private db: DatabaseSync) {
    // A crash after dispatch and before saving the receipt is not a known failure.
    db.prepare("UPDATE botler_team_delivery SET status='unknown' WHERE status='sending'").run();
  }
  config(): TeamConfig {
    const row = this.db.prepare("SELECT config FROM botler_team_config WHERE singleton=1").get();
    return row
      ? teamConfig.parse(JSON.parse(String(row.config)))
      : { group: null, messages: 40, daily: 10 };
  }
  configure(config: TeamConfig) {
    transaction(this.db, () => {
      if (this.config().group !== config.group)
        this.db.prepare("DELETE FROM botler_team_drafts").run();
      this.db
        .prepare("INSERT OR REPLACE INTO botler_team_config VALUES(1,?)")
        .run(JSON.stringify(teamConfig.parse(config)));
    });
  }
  used() {
    return Number(
      this.db.prepare("SELECT calls FROM botler_team_usage WHERE day=?").get(today())?.calls ?? 0,
    );
  }
  charge() {
    return !!this.db
      .prepare(`INSERT INTO botler_team_usage VALUES(?,1)
  ON CONFLICT(day) DO UPDATE SET calls=calls+1 WHERE calls<?`)
      .run(today(), this.config().daily).changes;
  }
  admit(scope: string, event: string) {
    this.db.prepare("DELETE FROM botler_team_drafts WHERE expires<=?").run(Date.now());
    return !!this.db
      .prepare("INSERT OR IGNORE INTO botler_team_events VALUES(?,?)")
      .run(scope, event).changes;
  }
  draft(scope: string, id: string): Draft | undefined {
    const row = this.db
      .prepare("SELECT * FROM botler_team_drafts WHERE scope=? AND id=? AND expires>?")
      .get(scope, id, Date.now());
    if (!row) return;
    return {
      id,
      revision: Number(row.revision),
      card: row.card ? String(row.card) : null,
      body: draftBody.parse(JSON.parse(String(row.body))),
    };
  }
  save(scope: string, body: DraftBody, old?: Draft) {
    const id = old?.id ?? shortId();
    const data = JSON.stringify(draftBody.parse(body));
    if (old) {
      if (
        !this.db
          .prepare(
            "UPDATE botler_team_drafts SET revision=revision+1,body=?,card=NULL WHERE scope=? AND id=? AND revision=? AND expires>?",
          )
          .run(data, scope, id, old.revision, Date.now()).changes
      )
        return;
    } else
      this.db
        .prepare("INSERT INTO botler_team_drafts VALUES(?,?,1,?,NULL,?)")
        .run(id, scope, Date.now() + 1800000, data);
    return this.draft(scope, id);
  }
  bind(d: Draft, card: string) {
    this.db
      .prepare("UPDATE botler_team_drafts SET card=? WHERE id=? AND revision=?")
      .run(card, d.id, d.revision);
  }
  remove(scope: string, d: Draft) {
    return !!this.db
      .prepare("DELETE FROM botler_team_drafts WHERE scope=? AND id=? AND revision=? AND expires>?")
      .run(scope, d.id, d.revision, Date.now()).changes;
  }
  decision(scope: string, id: string) {
    return this.db
      .prepare("SELECT * FROM botler_team_decisions WHERE scope=? AND id=?")
      .get(scope, id) as Decision | undefined;
  }
  decisions(scope: string, publicOnly: boolean, history: boolean, page: number) {
    return this.db
      .prepare(`SELECT * FROM botler_team_decisions WHERE scope=? AND shared>=? AND (? OR invalidated IS NULL)
    ORDER BY confirmed DESC,rowid DESC LIMIT 6 OFFSET ?`)
      .all(scope, +publicOnly, +history, page * 5) as Decision[];
  }
  task(scope: string, id: string) {
    return this.db
      .prepare("SELECT * FROM botler_team_tasks WHERE scope=? AND id=?")
      .get(scope, id) as Task | undefined;
  }
  tasks(scope: string, publicOnly: boolean, filter: string, page: number) {
    return this.db
      .prepare(`SELECT t.*,(SELECT status FROM botler_team_delivery WHERE task=t.id ORDER BY rowid DESC LIMIT 1) delivery
  FROM botler_team_tasks t WHERE scope=? AND shared>=? AND listed=1
  AND (?!='waiting' OR state IN ('pending','notified'))
  AND (?!='late' OR (due<? AND state NOT IN ('done','review')))
  ORDER BY updated DESC,t.rowid DESC LIMIT 6 OFFSET ?`)
      .all(scope, +publicOnly, filter, filter, localTime(), page * 5) as Task[];
  }
  confirm(scope: string, d: Draft, owner: string) {
    return transaction(this.db, () => {
      const b = d.body;
      const prior = b.replaces ? this.decision(scope, b.replaces) : undefined;
      const follow = b.follow ? this.task(scope, b.follow) : undefined;
      if (b.replaces && (!prior || prior.invalidated || !b.remember)) return;
      if (
        b.follow &&
        (!follow || follow.revision !== b.expected || follow.state === "done" || !b.notify)
      )
        return;
      if (!this.remove(scope, d)) return;
      const now = localTime();
      const decision = b.remember && !b.expire ? shortId() : null;
      if (prior)
        this.db
          .prepare("UPDATE botler_team_decisions SET invalidated=?,successor=? WHERE id=?")
          .run(now, decision, prior.id);
      if (decision)
        this.db
          .prepare(`INSERT INTO botler_team_decisions
    (id,scope,shared,topic,decision,reason,source,author,confirmed,version,previous) VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
          .run(
            decision,
            scope,
            +b.shared,
            b.topic,
            b.decision,
            b.reason,
            b.source,
            owner,
            now,
            (prior?.version ?? 0) + 1,
            prior?.id ?? null,
          );
      if (!follow && (b.create || b.notify)) {
        this.db
          .prepare(`INSERT INTO botler_team_tasks
    (id,scope,shared,source_shared,assignee,name,deliverable,due,source,author,updated,listed,state,revision)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'pending',1)`)
          .run(
            d.id,
            scope,
            +b.shared,
            +b.shared,
            b.assignee,
            b.name,
            b.deliverable,
            b.due,
            b.source,
            owner,
            now,
            +b.create,
          );
      }
      return { decision, task: follow ?? this.task(scope, d.id) };
    });
  }
  delivery(task: Task) {
    return this.db
      .prepare("SELECT status FROM botler_team_delivery WHERE task=? AND revision=?")
      .get(task.id, task.revision)?.status;
  }
  claim(t: Task) {
    return transaction(this.db, () => {
      const kind = t.state === "pending" ? "initial" : "follow";
      const old = this.db
        .prepare(
          "SELECT id,status FROM botler_team_delivery WHERE task=? AND revision=? AND kind=?",
        )
        .get(t.id, t.revision, kind);
      if (old) {
        if (old.status !== "failed") return;
        this.db
          .prepare("UPDATE botler_team_delivery SET status='sending',attempted=? WHERE id=?")
          .run(Date.now(), String(old.id));
        return String(old.id);
      }
      const id = randomUUID();
      this.db
        .prepare("INSERT INTO botler_team_delivery VALUES(?,?,?,?,'sending',NULL,?)")
        .run(id, t.id, t.revision, kind, Date.now());
      return id;
    });
  }
  receipt(t: Task, key: string, status: "sent" | "failed" | "unknown", card?: string) {
    transaction(this.db, () => {
      this.db
        .prepare("UPDATE botler_team_delivery SET receipt=?,status=? WHERE id=?")
        .run(card ?? null, status, key);
      if (card)
        this.db
          .prepare(`UPDATE botler_team_tasks SET shared=1,card=?,updated=?,
    state=CASE WHEN state='pending' THEN 'notified' ELSE state END, revision=revision+CASE WHEN state='pending' THEN 1 ELSE 0 END WHERE id=? AND revision=?`)
          .run(card, localTime(), t.id, t.revision);
    });
  }
  transition(t: Task, next: TeamState, obstacle = "") {
    return !!this.db
      .prepare(`UPDATE botler_team_tasks SET state=?,obstacle=?,revision=revision+1,updated=?
    WHERE id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM botler_team_delivery WHERE task=? AND status='sending')`)
      .run(next, obstacle, localTime(), t.id, t.revision, t.id).changes;
  }
  bindTask(t: Task, card: string) {
    this.db
      .prepare("UPDATE botler_team_tasks SET card=? WHERE id=? AND revision=?")
      .run(card, t.id, t.revision);
  }
}
