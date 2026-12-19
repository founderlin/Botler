import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  type PlanBooking,
  type PlanDay,
  type PlanResult,
  WindowsSchema,
  WorkFieldsSchema,
  type WorkParams,
} from "@pibot/botler-contract";
import { transaction } from "@pibot/storage";
import { allocate, type Range, type Task } from "./planner.ts";

// Only an explicit refusal can unlock an attempted write without verifying an event.
export class CalendarRejected extends Error {}
export interface CalendarPort {
  owner: string;
  calendar: string;
  busy(day: string, signal: AbortSignal): Promise<(Range & { id: string })[]>;
  inspect(
    id: string,
    marker: string,
    signal: AbortSignal,
  ): Promise<{ day: string; start: number; end: number } | null>;
  write(job: Intent, signal: AbortSignal): Promise<string>;
  find(job: Intent, signal: AbortSignal): Promise<string | null>;
}
export type Intent = {
  id: string;
  work_id: string;
  day: string;
  start_min: number;
  end_min: number;
  owner_key: string;
  calendar_id: string;
  marker: string;
  event_id: string | null;
};
type Block = Omit<Intent, "id"> & { mode: "manual" | "calendar" };
type DayQuery = WorkParams<"botler.work.day">;
const sample = [
  { start: 600, end: 645, busy: false },
  { start: 960, end: 1005, busy: false },
  { start: 1020, end: 1080, busy: false },
];
const sameTime = (a: Range & { day: string }, b: Intent | Block) =>
  a.day === b.day && a.start === b.start_min && a.end === b.end_min;
export class PlanStore {
  private writing = false;
  constructor(
    private db: DatabaseSync,
    private calendar: (signal: AbortSignal) => Promise<CalendarPort>,
    private clock = () => new Date(),
  ) {}
  private now(demo: boolean) {
    return demo
      ? String(
          this.db.prepare("SELECT moment FROM botler_simulation WHERE singleton=1").get()?.moment ??
            "2026-12-17T01:00:00.000Z",
        )
      : this.clock().toISOString();
  }
  private log(id: string, kind: string, demo = false) {
    this.db
      .prepare("INSERT INTO botler_activity(work_id,kind,at) VALUES(?,?,?)")
      .run(id, kind, this.now(demo));
  }
  save(input: WorkParams<"botler.work.windows">): PlanResult {
    const { day, demo, revision, windows } = input;
    const changed =
      revision === 0
        ? this.db
            .prepare(
              "INSERT OR IGNORE INTO botler_availability(demo,day,version,windows) VALUES(?,?,1,?)",
            )
            .run(+demo, day, JSON.stringify(windows))
        : this.db
            .prepare(
              "UPDATE botler_availability SET windows=?,version=version+1 WHERE demo=? AND day=? AND version=?",
            )
            .run(JSON.stringify(windows), +demo, day, revision);
    return { status: changed.changes ? "ok" : "stale" };
  }
  estimate(input: WorkParams<"botler.work.estimate">): PlanResult {
    return transaction(this.db, () => {
      const row = this.db
        .prepare(
          "SELECT w.*,e.minutes FROM botler_work w LEFT JOIN botler_estimate e ON e.work_id=w.id WHERE w.id=? AND w.demo=?",
        )
        .get(input.id, +input.demo);
      if (
        !row ||
        this.minutes(row) !== input.previous ||
        ["done", "paused"].includes(String(row.status))
      )
        return { status: "stale" };
      this.db
        .prepare("INSERT OR REPLACE INTO botler_estimate(work_id,minutes) VALUES(?,?)")
        .run(input.id, input.minutes);
      this.log(input.id, "estimated", input.demo);
      return { status: "ok" };
    });
  }
  private minutes(row: Record<string, unknown>) {
    return Number(
      row.minutes ??
        (row.review_key || row.scenario === "bracket" || row.scenario === "corrected"
          ? 20
          : row.scenario === "schedule" || /ocr|核稿|排期/i.test(String(row.title))
            ? 45
            : 30),
    );
  }
  private block(id: string) {
    return this.db.prepare("SELECT * FROM botler_block WHERE work_id=?").get(id) as
      | Block
      | undefined;
  }
  private pending(id: string) {
    return this.db
      .prepare("SELECT * FROM botler_approval WHERE work_id=? AND state='unknown'")
      .get(id) as Intent | undefined;
  }
  private snapshot(
    { demo, day, calendar }: DayQuery,
    events: (Range & { id: string })[],
    port?: CalendarPort,
  ): PlanDay {
    const prefs = this.db
      .prepare("SELECT version,windows FROM botler_availability WHERE demo=? AND day=?")
      .get(+demo, day);
    const windows = prefs
      ? WindowsSchema.parse(JSON.parse(String(prefs.windows)))
      : demo && day === "2026-12-17"
        ? sample
        : [];
    const rows = this.db
      .prepare(`SELECT w.*,e.minutes FROM botler_work w LEFT JOIN botler_estimate e ON e.work_id=w.id
   WHERE w.demo=? AND (w.status NOT IN ('paused','done') OR EXISTS(SELECT 1 FROM botler_block b WHERE b.work_id=w.id AND b.day=?) OR EXISTS(SELECT 1 FROM botler_approval a WHERE a.work_id=w.id AND a.state='unknown'))
   ORDER BY w.seq DESC LIMIT 501`)
      .all(+demo, day);
    const occupied: Range[] = [],
      own = new Map<string, Range>();
    const tasks = rows.slice(0, 500).map((row) => {
      const id = String(row.id);
      const fields = WorkFieldsSchema.parse(JSON.parse(String(row.fields)));
      const block = this.block(id),
        pending = this.pending(id);
      for (const reservation of [block, pending])
        if (reservation?.day === day)
          occupied.push({ start: reservation.start_min, end: reservation.end_min });
      if (
        port &&
        block?.event_id &&
        block.day === day &&
        block.owner_key === port.owner &&
        block.calendar_id === port.calendar
      )
        own.set(block.event_id, { start: block.start_min, end: block.end_min });
      return {
        id,
        status: String(row.status),
        version: Number(row.version),
        minutes: this.minutes(row),
        deadline: fields.deadline,
        latestAction: fields.latestAction,
        snooze: row.snoozed_until as string | null,
        block: block
          ? {
              day: block.day,
              start: block.start_min,
              end: block.end_min,
              mode: block.mode,
              eventId: block.event_id,
            }
          : null,
        pending: pending
          ? { day: pending.day, start: pending.start_min, end: pending.end_min }
          : null,
      } satisfies Task;
    });
    const external = events.filter((e) => {
      const saved = own.get(e.id);
      return !saved || saved.start !== e.start || saved.end !== e.end;
    });
    const plan = allocate(
      day,
      Date.parse(this.now(demo)),
      windows,
      external,
      tasks,
      occupied,
      calendar,
    );
    const data = {
      day,
      demo,
      calendar,
      revision: Number(prefs?.version ?? 0),
      windows,
      ...plan,
      limited: rows.length > 500,
    };
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([data, tasks.map((t) => t.version), port?.owner, port?.calendar]))
      .digest("hex");
    return { ...data, fingerprint };
  }
  async day(input: DayQuery, signal: AbortSignal) {
    if (input.demo && input.calendar) throw Error("demo_calendar_forbidden");
    const port = input.calendar ? await this.calendar(signal) : undefined;
    return this.snapshot(input, port ? await port.busy(input.day, signal) : [], port);
  }
  private commit(job: Intent, eventId: string) {
    return transaction(this.db, () => {
      const updated = this.db
        .prepare(
          "UPDATE botler_approval SET state='verified',event_id=? WHERE id=? AND state='unknown'",
        )
        .run(eventId, job.id);
      if (!updated.changes) return;
      this.db
        .prepare("INSERT OR REPLACE INTO botler_block VALUES(?,?,?,?, 'calendar',?,?,?,?)")
        .run(
          job.work_id,
          job.day,
          job.start_min,
          job.end_min,
          job.owner_key,
          job.calendar_id,
          eventId,
          job.marker,
        );
      this.log(job.work_id, "calendar_verified");
    });
  }
  private async verify(job: Intent, port: CalendarPort, signal: AbortSignal): Promise<PlanResult> {
    if (job.owner_key !== port.owner || job.calendar_id !== port.calendar)
      return { status: "forbidden" };
    try {
      const event = job.event_id ?? (await port.find(job, signal));
      if (event) {
        const data = await port.inspect(event, job.marker, signal);
        if (data && sameTime(data, job)) {
          this.commit(job, event);
          return { status: "ok", eventId: event };
        }
      }
    } catch {
      /* An ambiguous receipt must stay locked for a later read-only check. */
    }
    return { status: "unknown" };
  }
  async book(input: PlanBooking, signal: AbortSignal): Promise<PlanResult> {
    if (this.writing) return { status: "conflict" };
    if (!input.confirmed || (input.demo && input.calendar)) return { status: "forbidden" };
    this.writing = true;
    try {
      const { id, day, demo, operationId } = input;
      const prior = this.db
        .prepare("SELECT work_id,state FROM botler_approval WHERE id=?")
        .get(operationId);
      if (prior && prior.work_id !== id) return { status: "invalid" };
      if (prior && prior.state !== "unknown") return { status: "duplicate" };
      const row = this.db.prepare("SELECT demo FROM botler_work WHERE id=?").get(id);
      if (!row || !!row.demo !== demo) return { status: "invalid" };
      const port = input.calendar ? await this.calendar(signal) : undefined;
      const pending = this.pending(id);
      if (pending)
        return port && (prior || input.action === "verify")
          ? await this.verify(pending, port, signal)
          : { status: "unknown" };
      if (input.action === "verify" || prior) return { status: "stale" };
      const old = this.block(id);
      if (input.action === "cancel" && old?.mode !== "manual") return { status: "forbidden" };
      if (old?.mode === "calendar") {
        if (
          !port ||
          port.owner !== old.owner_key ||
          port.calendar !== old.calendar_id ||
          !old.event_id
        )
          return { status: "forbidden" };
        const event = await port.inspect(old.event_id, old.marker, signal);
        if (!event || !sameTime(event, old)) return { status: "conflict" };
      }
      const events = port ? await port.busy(day, signal) : [];
      signal.throwIfAborted();
      const fresh = this.snapshot(input, events, port);
      if (fresh.fingerprint !== input.fingerprint || fresh.limited) return { status: "stale" };
      const proposal = fresh.entries.find((e) => e.id === id)?.proposed;
      const cancel = input.action === "cancel";
      if (!cancel && !proposal) return { status: "conflict" };
      const slot = cancel && old ? { start: old.start_min, end: old.end_min } : proposal;
      if (!slot) return { status: "invalid" };
      const marker = old?.marker ?? randomUUID();
      const send = !!port && !cancel;
      transaction(this.db, () => {
        this.db
          .prepare("INSERT INTO botler_approval VALUES(?,?,?,?,?,?,?,?,?,?,?)")
          .run(
            operationId,
            id,
            day,
            slot.start,
            slot.end,
            send ? "unknown" : cancel ? "cancelled" : "manual",
            port?.owner ?? null,
            port?.calendar ?? null,
            marker,
            old?.event_id ?? null,
            this.now(demo),
          );
        if (cancel) this.db.prepare("DELETE FROM botler_block WHERE work_id=?").run(id);
        else if (!port)
          this.db
            .prepare(
              "INSERT OR REPLACE INTO botler_block VALUES(?,?,?,?,'manual',NULL,NULL,NULL,?)",
            )
            .run(id, day, slot.start, slot.end, marker);
        this.log(
          id,
          cancel ? "unreserved" : port ? "calendar_pending" : old ? "rescheduled" : "reserved",
          demo,
        );
      });
      if (!port || cancel) return { status: "ok" };
      const job = this.pending(id);
      if (!job) throw Error("missing_intent");
      try {
        const receipt = await port.write(job, signal);
        this.db.prepare("UPDATE botler_approval SET event_id=? WHERE id=?").run(receipt, job.id);
        job.event_id = receipt;
      } catch (error) {
        if (error instanceof CalendarRejected) {
          transaction(this.db, () => {
            this.db
              .prepare("UPDATE botler_approval SET state='rejected' WHERE id=? AND state='unknown'")
              .run(job.id);
            this.log(id, "calendar_rejected");
          });
          return { status: "forbidden" };
        }
        /* Read by the existing ID or unique marker before reporting any result. */
      }
      return await this.verify(job, port, signal);
    } catch {
      return { status: "offline" };
    } finally {
      this.writing = false;
    }
  }
}
