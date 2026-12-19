import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  type WorkActivity,
  type WorkDetail,
  type WorkFields,
  WorkFieldsSchema,
  type WorkItem,
  type WorkList,
  type WorkMaterial,
  type WorkMutation,
  type WorkParams,
} from "@pibot/botler-contract";
import { RpcError, RpcErrorCodes } from "@pibot/protocol-base";
import { readTransaction, transaction } from "@pibot/storage";
import { reviewMeetings } from "./review.ts";
import { nextShanghaiMorning } from "./schedule.ts";

type State = WorkItem["status"];
type Reason = NonNullable<WorkItem["currentReminder"]>;
type Mutation = { operationId: string; id: string; expectedVersion: number };
type WorkRow = {
  id: string;
  seq: number;
  scenario: WorkItem["scenario"];
  snoozed_until: string | null;
  approved: number;
  evidence_count: number;
  withdrawn: number;
  topic_id: string | null;
  review_key: string | null;
  fields: string;
  status: State;
  paused_from: State | null;
  version: number;
  demo: number;
  updated_at: string;
  description: string;
  confirmed: number;
  cycle: number;
  next_at: string | null;
  reason: Reason | null;
};
type ActivityRow = Omit<WorkActivity, "workId" | "demo"> & { work_id: string; demo: number };
type NewWork = {
  id?: string;
  fields: WorkFields;
  draft?: string;
  status?: State;
  scenario?: WorkItem["scenario"];
  topicId?: string;
  demo?: boolean;
  evidence?: readonly { source: "user" | "meeting"; text: string }[];
};

const limit = 60;
const workQuery = `SELECT w.*, d.description, d.confirmed, s.cycle, s.next_at,
  (SELECT count(*) FROM botler_evidence e WHERE e.work_id=w.id) AS evidence_count,
  EXISTS(SELECT 1 FROM botler_evidence e WHERE e.work_id=w.id AND e.body IS NULL) AS withdrawn,
  (SELECT reason FROM botler_outbox o WHERE o.work_id=w.id AND cleared_at IS NULL AND w.status NOT IN ('paused', 'done')
   ORDER BY at DESC, reason ASC LIMIT 1) AS reason
  FROM botler_work w JOIN botler_dependency d ON d.work_id=w.id
  JOIN botler_watch s ON s.work_id=w.id`;
const activityQuery = `SELECT a.*, w.title, w.demo FROM botler_activity a
  JOIN botler_work w ON w.id=a.work_id`;
const activityView = (row: ActivityRow): WorkActivity => ({
  id: row.id,
  workId: row.work_id,
  title: row.title,
  demo: !!row.demo,
  kind: row.kind,
  at: row.at,
});
const scheduled = (state: State) => state !== "paused" && state !== "done";

// An explicit latest-action time takes priority. A deadline alone still gets an advance check.
const latestAction = (item: WorkItem) =>
  item.latestAction ??
  (item.deadline ? new Date(Date.parse(item.deadline) - 2 * 60 * 60 * 1000).toISOString() : null);

export class WorkStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  private row(id: string) {
    const row = this.db.prepare(`${workQuery} WHERE w.id=?`).get(id) as WorkRow | undefined;
    if (!row) throw new RpcError(RpcErrorCodes.invalidParams, "botler_work_missing");
    return row;
  }

  private view(row: WorkRow): WorkItem {
    const fields = WorkFieldsSchema.parse(JSON.parse(row.fields));
    const morning = nextShanghaiMorning(
      row.demo ? new Date(this.simulation().moment) : this.clock(),
    );
    return {
      ...fields,
      dependency: row.description,
      id: row.id,
      version: row.version,
      status: row.status,
      demo: !!row.demo,
      updatedAt: row.updated_at,
      currentReminder: row.snoozed_until ? null : row.reason,
      review: row.review_key
        ? reviewMeetings(
            this.db
              .prepare(
                "SELECT e.body FROM botler_evidence e JOIN botler_grant g ON g.id=e.grant_id WHERE e.work_id=? AND g.revoked_at IS NULL",
              )
              .all(row.id)
              .map((e) => (e.body === null ? null : String(e.body))),
          )
        : null,
      scenario: row.scenario,
      approved: !!row.approved,
      evidenceCount: row.evidence_count,
      withdrawn: !!row.withdrawn,
      snoozedUntil: row.snoozed_until,
      topicId: row.topic_id,
      nextCheck: scheduled(row.status)
        ? row.next_at && row.next_at < morning
          ? row.next_at
          : morning
        : null,
    };
  }

  private activity(kind: WorkActivity["kind"], id: string, now: string) {
    this.db
      .prepare("INSERT INTO botler_activity(work_id, kind, at) VALUES (?, ?, ?)")
      .run(id, kind, now);
  }

  private decision(id: string, action: string, now: string) {
    this.db
      .prepare(`INSERT INTO botler_decision(work_id, work_version, action, at)
      SELECT id, version, ?, ? FROM botler_work WHERE id=?`)
      .run(action, now, id);
  }

  private remember(operationId: string, id: string) {
    this.db
      .prepare("INSERT INTO botler_inbox(operation_id, work_id) VALUES (?, ?)")
      .run(operationId, id);
  }

  private used(operationId: string) {
    return this.db.prepare("SELECT work_id FROM botler_inbox WHERE operation_id=?").get(operationId)
      ?.work_id as string | undefined;
  }

  private draft(id: string, body: string | undefined) {
    if (body === undefined) return;
    const latest = this.db
      .prepare(
        "SELECT version, body FROM botler_draft WHERE work_id=? ORDER BY version DESC LIMIT 1",
      )
      .get(id);
    if (latest?.body === body || (!latest && !body)) return;
    this.db
      .prepare("INSERT INTO botler_draft(work_id, version, body) VALUES (?, ?, ?)")
      .run(id, Number(latest?.version ?? 0) + 1, body);
  }

  private evidence(id: string, source: "user" | "meeting", body: string, meetingId?: string) {
    const grantId = randomUUID();
    this.db.prepare("INSERT INTO botler_grant(id, work_id) VALUES (?, ?)").run(grantId, id);
    this.db
      .prepare(
        "INSERT INTO botler_evidence(id, work_id, grant_id, source, body, meeting_id) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(randomUUID(), id, grantId, source, body, meetingId ?? null);
  }

  private nextDeadline(item: WorkItem, cycle: number) {
    if (!scheduled(item.status)) return null;
    if (item.snoozedUntil) return item.snoozedUntil;
    const sent = new Set(
      this.db
        .prepare("SELECT reason FROM botler_outbox WHERE work_id=? AND cycle=?")
        .all(item.id, cycle)
        .map((row) => row.reason),
    );
    if (sent.has("deadline")) return null;
    const actionAt = latestAction(item);
    return actionAt && actionAt !== item.deadline && !sent.has("latest_action")
      ? actionAt
      : item.deadline;
  }

  private refresh(id: string, now: string, reset: boolean, clear: boolean = reset) {
    if (clear) {
      this.db
        .prepare("UPDATE botler_outbox SET cleared_at=? WHERE work_id=? AND cleared_at IS NULL")
        .run(now, id);
    }
    const row = this.row(id);
    const cycle = row.cycle + Number(reset);
    this.db
      .prepare("UPDATE botler_watch SET next_at=?, cycle=? WHERE work_id=?")
      .run(this.nextDeadline(this.view(row), cycle), cycle, id);
  }

  private insert(input: NewWork, now: string) {
    const id = input.id ?? randomUUID();
    const { fields, draft, status = "active" } = input;
    this.db
      .prepare(`INSERT INTO botler_work(id, fields, title, status, demo, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)`)
      .run(
        id,
        JSON.stringify({ ...fields, dependency: "" }),
        fields.title,
        status,
        Number(!!input.demo),
        now,
      );
    this.db
      .prepare("INSERT INTO botler_dependency(work_id, description) VALUES (?, ?)")
      .run(id, fields.dependency);
    this.db
      .prepare("UPDATE botler_work SET scenario=?, topic_id=? WHERE id=?")
      .run(input.scenario ?? null, input.topicId ?? null, id);
    this.db.prepare("INSERT INTO botler_watch(work_id) VALUES (?)").run(id);
    this.draft(id, draft);
    for (const evidence of input.evidence ?? []) this.evidence(id, evidence.source, evidence.text);
    this.activity("created", id, now);
    this.decision(id, "create", now);
    this.refresh(id, now, false);
    return id;
  }

  detail(id: string): WorkDetail {
    return readTransaction(this.db, () => {
      const row = this.row(id);
      const draft = this.db
        .prepare(
          "SELECT version, body FROM botler_draft WHERE work_id=? ORDER BY version DESC LIMIT 1",
        )
        .get(id);
      const evidence = this.db
        .prepare(`SELECT e.id, e.grant_id AS grantId, e.source,
        CASE WHEN g.revoked_at IS NULL THEN (SELECT title FROM botler_material WHERE id=e.meeting_id) END AS meetingTitle,
        CASE WHEN g.revoked_at IS NULL THEN e.body END AS text, g.revoked_at IS NOT NULL AS revoked
        FROM botler_evidence e JOIN botler_grant g ON g.id=e.grant_id WHERE e.work_id=? ORDER BY e.rowid`)
        .all(id);
      const route = this.db
        .prepare("SELECT target,primary_end,token FROM botler_route WHERE work_id=?")
        .get(id);
      const deliveries = this.db
        .prepare(`SELECT destination,reason,at,receipt,
        CASE WHEN delivery='queued' AND cleared_at IS NOT NULL THEN 'cancelled' ELSE delivery END AS state
        FROM botler_outbox WHERE work_id=? AND delivery IS NOT NULL ORDER BY at DESC LIMIT 12`)
        .all(id) as WorkDetail["deliveries"];
      return {
        route: route
          ? {
              target: String(route.target),
              primary: route.primary_end === "feishu" ? "feishu" : "desktop",
              code: String(route.token) + "-" + row.version,
            }
          : null,
        deliveries,
        item: this.view(row),
        draft: String(draft?.body ?? ""),
        draftVersion: Number(draft?.version ?? 0),
        windowConfirmed: !!row.confirmed,
        evidence: evidence.map((e) => ({ ...e, revoked: !!e.revoked })) as WorkDetail["evidence"],
        activity: (
          this.db
            .prepare(`${activityQuery} WHERE w.id=? ORDER BY a.id DESC LIMIT ?`)
            .all(id, limit) as ActivityRow[]
        ).map(activityView),
      };
    });
  }

  list(input: WorkParams<"botler.work.list">): WorkList {
    return readTransaction(this.db, () => {
      const demo = Number(!!input.demo);
      const items = this.db
        .prepare(`${workQuery} WHERE w.demo=? AND w.seq < ?
        AND (? IS NULL OR w.status=?) ORDER BY w.seq DESC LIMIT ?`)
        .all(
          demo,
          input.before ?? Number.MAX_SAFE_INTEGER,
          input.status ?? null,
          input.status ?? null,
          limit + 1,
        ) as WorkRow[];
      const activity = this.db
        .prepare(`${activityQuery} WHERE w.demo=? AND a.id < ?
        ORDER BY a.id DESC LIMIT ?`)
        .all(demo, input.activityBefore ?? Number.MAX_SAFE_INTEGER, limit + 1) as ActivityRow[];
      return {
        items: items.slice(0, limit).map((row) => this.view(row)),
        activity: activity.slice(0, limit).map(activityView),
        ...(items.length > limit ? { before: items[limit - 1]?.seq } : {}),
        ...(activity.length > limit ? { activityBefore: activity[limit - 1]?.id } : {}),
        reminders: Number(
          this.db
            .prepare(`SELECT count(*) AS count FROM botler_work w
          WHERE w.demo=? AND w.snoozed_until IS NULL AND w.status NOT IN ('paused','done') AND EXISTS (SELECT 1 FROM botler_outbox o WHERE o.work_id=w.id AND cleared_at IS NULL)`)
            .get(demo)?.count,
        ),
        simulatedAt: demo ? this.simulation().moment : null,
        demoAvailable: !!this.db.prepare("SELECT 1 FROM botler_work WHERE demo=1 LIMIT 1").get(),
      };
    });
  }

  private timesValid(fields: WorkFields) {
    return !fields.deadline || !fields.latestAction || fields.latestAction <= fields.deadline;
  }

  create(input: WorkParams<"botler.work.create">): WorkMutation {
    return transaction(this.db, () => {
      const existing = this.used(input.operationId);
      if (existing) return { outcome: "duplicate", detail: this.detail(existing) };
      if (!this.timesValid(input.fields))
        throw new RpcError(RpcErrorCodes.invalidParams, "botler_work_deadline_order");
      const id = this.insert(
        {
          fields: input.fields,
          topicId: input.topicId,
          draft: input.draft,
          evidence: input.original ? [{ source: "user", text: input.original }] : [],
        },
        this.clock().toISOString(),
      );
      if (input.meetingId) {
        const meeting = this.db
          .prepare("SELECT body FROM botler_material WHERE kind='meeting' AND id=?")
          .get(input.meetingId);
        if (!meeting) throw new RpcError(RpcErrorCodes.invalidParams, "missing_meeting");
        this.evidence(id, "meeting", String(meeting.body), input.meetingId);
        this.activity("referenced", id, this.clock().toISOString());
      }
      this.remember(input.operationId, id);
      return { outcome: "applied", detail: this.detail(id) };
    });
  }

  review(input: WorkParams<"botler.work.review">): WorkMutation {
    return transaction(this.db, () => {
      const key = [...new Set(input.meetingIds)].sort();
      if (key.length !== 3)
        throw new RpcError(RpcErrorCodes.invalidParams, "distinct_meetings_required");
      const prior = this.db
        .prepare("SELECT id FROM botler_work WHERE review_key=?")
        .get(key.join(","));
      if (prior) return { outcome: "duplicate", detail: this.detail(String(prior.id)) };
      if (this.used(input.operationId))
        throw new RpcError(RpcErrorCodes.invalidParams, "operation_reused");
      const now = this.clock().toISOString();
      const id = this.insert(
        {
          fields: {
            title: input.title,
            project: "A · R2",
            deadline: input.deadline,
            latestAction: null,
            dependency: "",
            followUp: "",
            stopCondition: "",
            owner: "",
            recipient: "",
          },
          topicId: input.topicId,
          status: "decision",
        },
        now,
      );
      for (const meetingId of key) {
        const meeting = this.db
          .prepare("SELECT body FROM botler_material WHERE kind='meeting' AND id=?")
          .get(meetingId);
        if (!meeting) throw new RpcError(RpcErrorCodes.invalidParams, "missing_meeting");
        this.evidence(id, "meeting", String(meeting.body), meetingId);
      }
      this.db.prepare("UPDATE botler_work SET review_key=? WHERE id=?").run(key.join(","), id);
      this.activity("investigated", id, now);
      this.remember(input.operationId, id);
      return { outcome: "applied", detail: this.detail(id) };
    });
  }

  route(input: WorkParams<"botler.work.route">) {
    return this.mutate(input, (row, now) => {
      if (row.demo) return false;
      const old = this.db
        .prepare("SELECT target,token FROM botler_route WHERE work_id=?")
        .get(row.id);
      if (input.binding) {
        const token =
          old?.target === input.binding.target
            ? String(old.token)
            : "B" + randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
        this.db
          .prepare(
            "INSERT OR REPLACE INTO botler_route(work_id,target,primary_end,token) VALUES(?,?,?,?)",
          )
          .run(row.id, input.binding.target, input.binding.primary, token);
      } else this.db.prepare("DELETE FROM botler_route WHERE work_id=?").run(row.id);
      this.db
        .prepare("UPDATE botler_work SET version=version+1,updated_at=? WHERE id=?")
        .run(now, row.id);
      this.activity(input.binding ? "linked" : "unlinked", row.id, now);
      this.decision(row.id, input.binding?.primary ?? "unlink", now);
      return true;
    });
  }

  confirm(target: string, code: string, release: boolean) {
    return transaction(this.db, () => {
      const [token, version] = code.toUpperCase().split("-");
      if (!token || !version) return false;
      const binding = this.db
        .prepare("SELECT work_id FROM botler_route WHERE target=? AND token=?")
        .get(target, token);
      if (!binding) return false;
      const id = String(binding.work_id);
      const row = this.row(id);
      if (
        row.demo ||
        !!row.review_key !== release ||
        !scheduled(row.status) ||
        String(row.version) !== version
      )
        return false;
      const result = this.act({
        id,
        expectedVersion: row.version,
        operationId: randomUUID(),
        action: row.review_key ? "release" : "complete",
      });
      if (result.outcome !== "applied") return false;
      this.activity("remote_completed", id, this.clock().toISOString());
      return true;
    });
  }

  materials({ kind, before }: WorkParams<"botler.work.materials">) {
    const rows = this.db
      .prepare(
        "SELECT seq,id,kind,title,body,created_at AS createdAt FROM botler_material WHERE kind=? AND seq<? ORDER BY seq DESC LIMIT ?",
      )
      .all(kind, before ?? Number.MAX_SAFE_INTEGER, limit + 1);
    return {
      items: rows.slice(0, limit).map(({ seq: _, ...item }) => item as WorkMaterial),
      before: rows.length > limit ? Number(rows[limit - 1]?.seq) : undefined,
    };
  }

  addMaterial(input: WorkParams<"botler.work.addMaterial">) {
    if (input.kind === "meeting" && !input.body) return { ok: false };
    const result = this.db
      .prepare(
        "INSERT OR IGNORE INTO botler_material(id,kind,title,body,created_at) VALUES(?,?,?,?,?)",
      )
      .run(input.id, input.kind, input.title, input.body, this.clock().toISOString());
    return { ok: !!result.changes };
  }

  removeMaterial(id: string) {
    return transaction(this.db, () => {
      const links = this.db
        .prepare("SELECT work_id,grant_id FROM botler_evidence WHERE meeting_id=?")
        .all(id);
      for (const link of links) {
        const item = this.row(String(link.work_id));
        this.revoke({
          id: item.id,
          grantId: String(link.grant_id),
          expectedVersion: item.version,
          operationId: randomUUID(),
        });
      }
      return { ok: !!this.db.prepare("DELETE FROM botler_material WHERE id=?").run(id).changes };
    });
  }

  correct(input: WorkParams<"botler.work.correct">) {
    return this.mutate(input, (row, now) => {
      const result = this.db
        .prepare(
          "UPDATE botler_evidence SET body=? WHERE grant_id=? AND work_id=? AND body IS NOT NULL",
        )
        .run(input.text, input.grantId, row.id);
      if (!result.changes) return false;
      this.db
        .prepare("UPDATE botler_work SET approved=0,version=version+1,updated_at=? WHERE id=?")
        .run(now, row.id);
      this.activity("corrected", row.id, now);
      this.decision(row.id, "correct", now);
      return true;
    });
  }

  private simulation() {
    const row = this.db
      .prepare("SELECT moment,language FROM botler_simulation WHERE singleton=1")
      .get();
    return {
      moment: String(row?.moment ?? "2026-12-17T01:00:00.000Z"),
      zh: row?.language !== "en",
    };
  }

  seedDemo(items: readonly NewWork[], reset = false, language: "zh" | "en" = "zh") {
    return transaction(this.db, () => {
      if (!reset && this.db.prepare("SELECT 1 FROM botler_simulation").get()) return false;
      // Only legacy examples or an explicitly reset sandbox can reach this block.
      this.db.exec("DELETE FROM botler_availability WHERE demo=1");
      for (const table of [
        "approval",
        "block",
        "estimate",
        "inbox",
        "outbox",
        "activity",
        "decision",
        "evidence",
        "grant",
        "draft",
        "watch",
        "dependency",
      ]) {
        this.db.exec(
          `DELETE FROM botler_${table} WHERE work_id IN (SELECT id FROM botler_work WHERE demo=1)`,
        );
      }
      this.db.exec("DELETE FROM botler_work WHERE demo=1");
      const now = "2026-12-17T01:00:00.000Z";
      this.db.prepare("INSERT OR REPLACE INTO botler_simulation VALUES(1,?,?)").run(now, language);
      for (const item of items) this.insert({ ...item, demo: true }, now);
      return true;
    });
  }

  advanceDemo() {
    return transaction(this.db, () => {
      const now = new Date(Date.parse(this.simulation().moment) + 30 * 60_000).toISOString();
      this.db.prepare("UPDATE botler_simulation SET moment=? WHERE singleton=1").run(now);
      this.checkDue(true);
    });
  }

  private mutate(input: Mutation, action: (row: WorkRow, now: string) => boolean): WorkMutation {
    return transaction(this.db, () => {
      const row = this.row(input.id);
      const earlier = this.used(input.operationId);
      if (earlier)
        return {
          outcome: earlier === row.id ? "duplicate" : "invalid",
          detail: this.detail(row.id),
        };
      if (input.expectedVersion !== row.version)
        return { outcome: "stale", detail: this.detail(row.id) };
      const now = row.demo ? this.simulation().moment : this.clock().toISOString();
      if (!action(row, now)) return { outcome: "invalid", detail: this.detail(row.id) };
      // A decision invalidates previously queued content, even if the account reconnects later.
      this.db
        .prepare(
          "UPDATE botler_outbox SET delivery='cancelled' WHERE work_id=? AND delivery='queued'",
        )
        .run(row.id);
      this.remember(input.operationId, row.id);
      return { outcome: "applied", detail: this.detail(row.id) };
    });
  }

  update(input: WorkParams<"botler.work.update">) {
    return this.mutate(input, (row, now) => {
      const old = this.view(row);
      const fields = WorkFieldsSchema.parse({
        ...Object.fromEntries(WorkFieldsSchema.keyof().options.map((key) => [key, old[key]])),
        ...input.fields,
      });
      if (!this.timesValid(fields)) return false;
      this.db
        .prepare(
          "UPDATE botler_work SET title=?, fields=?, approved=0,snoozed_until=NULL,version=version+1, updated_at=? WHERE id=?",
        )
        .run(fields.title, JSON.stringify({ ...fields, dependency: "" }), now, row.id);
      if (fields.dependency !== old.dependency) {
        this.db
          .prepare("UPDATE botler_dependency SET description=?, confirmed=0 WHERE work_id=?")
          .run(fields.dependency, row.id);
      }
      this.draft(row.id, input.draft);
      this.activity("updated", row.id, now);
      this.decision(row.id, "update", now);
      this.refresh(
        row.id,
        now,
        fields.deadline !== old.deadline || fields.latestAction !== old.latestAction,
      );
      return true;
    });
  }

  act(input: WorkParams<"botler.work.act">) {
    return this.mutate(input, (row, now) => {
      const isOpen = scheduled(row.status);
      const bracket =
        !!row.review_key || row.scenario === "bracket" || row.scenario === "corrected";
      const schedule = row.scenario === "schedule";
      const transitions = {
        wait: isOpen && row.status !== "waiting" && row.description ? "waiting" : null,
        confirm_window: !bracket && row.status === "waiting" && row.description ? "review" : null,
        pause: isOpen ? "paused" : null,
        resume: row.status === "paused" ? row.paused_from : null,
        complete: isOpen && !schedule && !bracket ? "done" : null,
        reopen:
          row.status === "done" ? (bracket ? "decision" : schedule ? "review" : "active") : null,
        hold: bracket && ["decision", "review"].includes(row.status) ? "waiting" : null,
        release: bracket && ["decision", "waiting", "review"].includes(row.status) ? "done" : null,
        correct_sample: row.scenario === "bracket" && isOpen ? "decision" : null,
        submit_review: bracket && ["decision", "waiting"].includes(row.status) ? "review" : null,
        approve:
          !bracket &&
          isOpen &&
          row.status !== "waiting" &&
          (input.draft ?? this.detail(row.id).draft).trim()
            ? "review"
            : null,
        sent:
          row.approved &&
          row.status === "review" &&
          (input.draft === undefined || input.draft === this.detail(row.id).draft)
            ? "done"
            : null,
        snooze: isOpen ? row.status : null,
      } as const;
      const target = transitions[input.action];
      if (!target) return false;
      this.db
        .prepare(
          "UPDATE botler_work SET status=?, paused_from=?, updated_at=?, version=version+1 WHERE id=?",
        )
        .run(target, target === "paused" ? row.status : null, now, row.id);
      const snooze =
        input.action === "snooze" ? new Date(Date.parse(now) + 30 * 60_000).toISOString() : null;
      this.db
        .prepare("UPDATE botler_work SET snoozed_until=?,approved=? WHERE id=?")
        .run(snooze, Number(input.action === "approve" || input.action === "sent"), row.id);
      if (["wait", "confirm_window", "reopen"].includes(input.action)) {
        this.db
          .prepare("UPDATE botler_dependency SET confirmed=? WHERE work_id=?")
          .run(Number(input.action === "confirm_window"), row.id);
      }
      let body = input.draft;
      if (input.action === "correct_sample") {
        const zh = this.simulation().zh;
        const corrected = zh
          ? "86 mm 对应 B 样机。撤回 8 mm 冲突，A 样机尺寸待核对。"
          : "86 mm belongs to B. The 8 mm conflict is withdrawn. Verify A.";
        this.db.prepare("UPDATE botler_work SET scenario='corrected' WHERE id=?").run(row.id);
        this.db
          .prepare("UPDATE botler_dependency SET description=? WHERE work_id=?")
          .run(corrected, row.id);
        this.evidence(row.id, "user", corrected);
      }
      if (schedule && input.action === "confirm_window") {
        const zh = this.simulation().zh;
        const window = zh ? "12 月 21 日 14:00–16:00" : "Dec 21, 14:00–16:00";
        const prior = body ?? this.detail(row.id).draft;
        body = prior.includes(window)
          ? prior
          : /停线窗口待定|Downtime TBD/.test(prior)
            ? prior.replace(/停线窗口待定|Downtime TBD/, window)
            : prior + "\n" + window;
        this.db
          .prepare("UPDATE botler_dependency SET description=? WHERE work_id=?")
          .run(window, row.id);
        this.evidence(row.id, "meeting", window);
      }
      this.draft(row.id, body);
      const activity: Record<typeof input.action, WorkActivity["kind"]> = {
        wait: "waiting",
        confirm_window: "window_confirmed",
        pause: "paused",
        resume: "resumed",
        complete: "completed",
        reopen: "reopened",
        hold: "held",
        release: "released",
        submit_review: "submitted",
        approve: "approved",
        sent: "sent",
        snooze: "snoozed",
        correct_sample: "corrected",
      };
      this.activity(activity[input.action], row.id, now);
      this.decision(row.id, input.action, now);
      if (input.action === "confirm_window") {
        this.db
          .prepare(
            "UPDATE botler_outbox SET cleared_at=? WHERE work_id=? AND reason='latest_action' AND cleared_at IS NULL",
          )
          .run(now, row.id);
      }
      this.refresh(
        row.id,
        now,
        input.action === "reopen" || !!snooze,
        target === "done" || input.action === "reopen" || !!snooze,
      );
      return true;
    });
  }

  revoke(input: WorkParams<"botler.work.revoke">) {
    return this.mutate(input, (row, now) => {
      const revoked = this.db
        .prepare(
          "UPDATE botler_grant SET revoked_at=? WHERE id=? AND work_id=? AND revoked_at IS NULL",
        )
        .run(now, input.grantId, row.id);
      if (!revoked.changes) return false;
      this.db.prepare("UPDATE botler_evidence SET body=NULL WHERE grant_id=?").run(input.grantId);
      this.db
        .prepare("UPDATE botler_work SET updated_at=?, approved=0,version=version+1 WHERE id=?")
        .run(now, row.id);
      this.activity("revoked", row.id, now);
      this.decision(row.id, "revoke", now);
      return true;
    });
  }

  nextWake(): string | null {
    const morning = nextShanghaiMorning(this.clock());
    const next = this.db
      .prepare(
        "SELECT min(next_at) AS at FROM botler_watch JOIN botler_work ON id=work_id WHERE demo=0",
      )
      .get()?.at;
    if (typeof next === "string") return next < morning ? next : morning;
    return this.db
      .prepare("SELECT 1 FROM botler_work WHERE demo=0 AND status NOT IN ('done','paused') LIMIT 1")
      .get()
      ? morning
      : null;
  }

  checkDue(demo = false): string[] {
    return transaction(this.db, () => {
      const now = demo ? this.simulation().moment : this.clock().toISOString();
      const rows = this.db
        .prepare(`${workQuery} WHERE w.demo=? AND s.next_at <= ? ORDER BY s.next_at,w.seq`)
        .all(Number(demo), now) as WorkRow[];
      const changed: string[] = [];
      for (const row of rows) {
        if (row.snoozed_until)
          this.db.prepare("UPDATE botler_work SET snoozed_until=NULL WHERE id=?").run(row.id);
        const item = this.view(row);
        if (scheduled(item.status)) {
          const reason = item.deadline && item.deadline <= now ? "deadline" : "latest_action";
          const result = this.db
            .prepare(
              "INSERT OR IGNORE INTO botler_outbox(work_id, cycle, reason, at) VALUES (?, ?, ?, ?)",
            )
            .run(row.id, row.cycle, reason, now);
          if (result.changes) {
            if (!demo) {
              const route = this.db
                .prepare("SELECT primary_end,token FROM botler_route WHERE work_id=?")
                .get(row.id);
              this.db
                .prepare(
                  "UPDATE botler_outbox SET delivery='cancelled' WHERE work_id=? AND delivery='queued'",
                )
                .run(row.id);
              this.db
                .prepare(
                  "UPDATE botler_outbox SET destination=?, token=?, work_version=?,delivery='queued' WHERE work_id=? AND cycle=? AND reason=?",
                )
                .run(
                  route?.primary_end ?? "desktop",
                  route?.token ?? null,
                  row.version,
                  row.id,
                  row.cycle,
                  reason,
                );
            }
            this.activity(reason, row.id, now);
            changed.push(row.id);
          }
        }
        this.refresh(row.id, now, false);
      }
      return changed;
    });
  }
}
