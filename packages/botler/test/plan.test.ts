import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { BotlerMethods, type PlanBooking, type PlanDay } from "@pibot/botler-contract";
import { runMigrations } from "@pibot/storage";
import { afterEach, expect, it, vi } from "vitest";
import { demoWork } from "../src/demo.ts";
import { type CalendarPort, CalendarRejected, type Intent, PlanStore } from "../src/plan-store.ts";
import { WorkStore } from "../src/store.ts";

const signal = new AbortController().signal;
const date = "2026-12-17";
const query = { day: date, demo: true, calendar: false };
const live = { ...query, demo: false, calendar: true };
const firstWindow = { start: 960, end: 1005, busy: false };
const windows = [firstWindow, { start: 1020, end: 1080, busy: false }];
const meeting = { id: "other", start: 960, end: 1005 };
const now = () => new Date("2026-12-17T01:00:00.000Z");
const approval = (p: PlanDay, id: string): PlanBooking => ({
  id,
  day: p.day,
  demo: p.demo,
  calendar: p.calendar,
  operationId: randomUUID(),
  action: "reserve",
  confirmed: true,
  fingerprint: p.fingerprint,
});
const dbs: DatabaseSync[] = [];
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});
function setup() {
  const db = new DatabaseSync(":memory:");
  dbs.push(db);
  runMigrations(db);
  const work = new WorkStore(db, now);
  const examples = demoWork("zh", now());
  work.seedDemo(examples);
  if (!examples[1]) throw Error("fixture");
  const id = work.create({ operationId: randomUUID(), fields: examples[1].fields }).detail.item.id;
  const events = new Map<string, Intent>();
  const port: CalendarPort = {
    owner: "owner",
    calendar: "primary",
    busy: vi.fn(async () => []),
    inspect: vi.fn(async (id, marker) => {
      const event = events.get(id);
      return event && marker === event.marker
        ? { day: event.day, start: event.start_min, end: event.end_min }
        : null;
    }),
    find: vi.fn(async (job) => [...events].find(([, e]) => e.marker === job.marker)?.[0] ?? null),
    write: vi.fn(async (job) => {
      events.set("only", job);
      return "only";
    }),
  };
  const resolve = vi.fn(async () => port);
  const plan = new PlanStore(db, resolve, now);
  plan.save({ ...live, revision: 0, windows });
  return { db, work, port, events, plan, id, resolve };
}

it("sorts across projects, leaves slack and never moves the 16:00 reservation without fresh approval", async () => {
  const { work, plan, resolve } = setup();
  const view = await plan.day(query, signal);
  expect(BotlerMethods["botler.work.day"].result.parse(view)).toEqual(view);
  const [a, b] = view.entries;
  expect(a).toMatchObject({ minutes: 20, proposed: { start: 600, end: 620 }, latest: 625 });
  expect(b).toMatchObject({ minutes: 45, proposed: { start: 960, end: 1005 } });
  expect(view.entries.filter((e) => e.reason === "waiting")).toHaveLength(2);
  if (!b) throw Error("missing_ocr");
  const request = approval(view, b.id);
  expect(await plan.book(request, signal)).toEqual({ status: "ok" });
  expect(await plan.book(request, signal)).toEqual({ status: "duplicate" });
  expect(
    plan.save({
      ...query,
      revision: 0,
      windows: [...view.windows, { start: 960, end: 1005, busy: true }],
    }).status,
  ).toBe("ok");
  const conflict = await plan.day(query, signal);
  expect(conflict.entries[1]).toMatchObject({
    reason: "conflict",
    block: { start: 960 },
    proposed: { start: 1020, end: 1065 },
  });
  const change = approval(conflict, b.id);
  expect(
    BotlerMethods["botler.work.book"].params.safeParse({ ...change, confirmed: false }).success,
  ).toBe(false);
  expect((await plan.book({ ...change, confirmed: false as true }, signal)).status).toBe(
    "forbidden",
  );
  expect((await plan.day(query, signal)).entries[1]?.block?.start).toBe(960);
  expect((await plan.book(change, signal)).status).toBe("ok");
  expect((await plan.day(query, signal)).entries[1]?.block?.start).toBe(1020);
  expect(work.detail(b.id).activity.map((a) => a.kind)).toContain("rescheduled");
  expect(resolve).not.toHaveBeenCalled();
  await expect(plan.day({ ...query, calendar: true }, signal)).rejects.toThrow();
  work.seedDemo(demoWork("zh", now()), true);
  expect((await plan.day(query, signal)).revision).toBe(0);
  expect((await plan.day(live, signal)).revision).toBe(1);
});
it("releases local time on pause and rejects stale availability, stale estimates and item changes", async () => {
  const { plan, work, id } = setup();
  const q = { ...live, calendar: false };
  const view = await plan.day(q, signal);
  const estimate = { demo: false, id, minutes: 15, previous: 45 };
  expect(plan.estimate(estimate).status).toBe("ok");
  expect(plan.estimate(estimate).status).toBe("stale");
  expect(plan.save({ ...q, windows: [], revision: 0 }).status).toBe("stale");
  expect((await plan.book(approval(view, id), signal)).status).toBe("stale");
  const before = approval(await plan.day(q, signal), id);
  work.update({ id, operationId: randomUUID(), expectedVersion: 1, fields: { title: "changed" } });
  expect((await plan.book(before, signal)).status).toBe("stale");
  expect((await plan.book(approval(await plan.day(q, signal), id), signal)).status).toBe("ok");
  work.act({ id, operationId: randomUUID(), expectedVersion: 2, action: "pause" });
  expect((await plan.day(q, signal)).entries).toEqual([]);
  work.act({ id, operationId: randomUUID(), expectedVersion: 3, action: "resume" });
  expect((await plan.day(q, signal)).entries[0]?.block).toBeNull();
});
it("does not join split or overlapping windows and does not count a simulated reservation as an event", async () => {
  const { plan, id } = setup();
  const q = { ...live, calendar: false };
  plan.save({
    ...q,
    revision: 1,
    windows: [firstWindow, firstWindow, { start: 970, end: 980, busy: true }],
  });
  const view = await plan.day(q, signal);
  expect(view.entries[0]).toMatchObject({ id, reason: "short", proposed: null, block: null });
  expect((await plan.book(approval(view, id), signal)).status).toBe("conflict");
});
it("rechecks remote busy and the owner, and only moves the exact previously verified event", async () => {
  const { plan, port, id, events } = setup();
  const req = approval(await plan.day(live, signal), id);
  port.busy = async () => [meeting];
  expect((await plan.book(req, signal)).status).toBe("stale");
  expect(port.write).not.toHaveBeenCalled();
  port.busy = async () => [];
  expect(await plan.book(req, signal)).toEqual({ status: "ok", eventId: "only" });
  port.busy = async () => [meeting, { ...meeting, id: "only" }];
  const moved = approval(await plan.day(live, signal), id);
  port.owner = "another";
  expect((await plan.book(moved, signal)).status).toBe("forbidden");
  port.owner = "owner";
  const event = events.get("only");
  if (!event) throw Error("missing_event");
  event.start_min++;
  expect((await plan.book(moved, signal)).status).toBe("conflict");
  event.start_min--;
  expect((await plan.book(moved, signal)).status).toBe("ok");
  expect(events.get("only")).toMatchObject({
    event_id: "only",
    start_min: 1020,
    marker: event.marker,
  });
  expect(events.size).toBe(1);
  expect(port.write).toHaveBeenCalledTimes(2);
});
it("persists an ambiguous dispatch before I/O, then verifies by marker and ID across restart without a second write", async () => {
  const { db, plan, port, id, resolve, events } = setup();
  const req = approval(await plan.day(live, signal), id);
  let sent: Intent | undefined;
  port.write = vi.fn(async (job) => {
    sent = job;
    expect(db.prepare("SELECT state FROM botler_approval").get()?.state).toBe("unknown");
    throw Error("lost reply");
  });
  expect((await plan.book(req, signal)).status).toBe("unknown");
  expect((await plan.day(live, signal)).entries[0]).toMatchObject({
    reason: "unknown",
    block: null,
  });
  const reboot = new PlanStore(db, resolve, now);
  expect((await reboot.book({ ...req, operationId: randomUUID() }, signal)).status).toBe("unknown");
  if (!sent) throw Error("missing_request");
  events.set("recovered", sent);
  expect(await reboot.book(req, signal)).toEqual({ status: "ok", eventId: "recovered" });
  expect((await reboot.book(req, signal)).status).toBe("duplicate");
  expect(port.write).toHaveBeenCalledTimes(1);
});
it("serializes double approval and never succeeds on ID alone", async () => {
  const { plan, port, id } = setup();
  port.inspect = async () => null;
  const req = approval(await plan.day(live, signal), id);
  const results = await Promise.all([plan.book(req, signal), plan.book(req, signal)]);
  expect(results.map((x) => x.status)).toEqual(["unknown", "conflict"]);
  expect(port.write).toHaveBeenCalledTimes(1);
});
it("keeps manual scheduling available when the calendar explicitly refuses a write", async () => {
  const { plan, port, id } = setup();
  port.write = async () => {
    throw new CalendarRejected();
  };
  const approved = approval(await plan.day(live, signal), id);
  expect((await plan.book(approved, signal)).status).toBe("forbidden");
  const local = await plan.day({ ...live, calendar: false }, signal);
  expect(local.entries[0]).toMatchObject({ pending: null, block: null, reason: "ready" });
  expect((await plan.book(approval(local, id), signal)).status).toBe("ok");
});
it("offers the existing simulated interval for explicit publication, never writing on connection", async () => {
  const { plan, port, id } = setup();
  const local = await plan.day({ ...live, calendar: false }, signal);
  expect((await plan.book(approval(local, id), signal)).status).toBe("ok");
  const publish = await plan.day(live, signal);
  expect(publish.entries[0]).toMatchObject({
    reason: "transfer",
    proposed: { start: 960, end: 1005 },
    block: { mode: "manual" },
  });
  expect(port.write).not.toHaveBeenCalled();
  port.busy = async () => [meeting];
  expect((await plan.book(approval(publish, id), signal)).status).toBe("stale");
  const conflict = await plan.day(live, signal);
  expect(conflict.entries[0]).toMatchObject({
    reason: "conflict",
    proposed: { start: 1020, end: 1065 },
    block: { mode: "manual", start: 960 },
  });
  expect((await plan.book(approval(conflict, id), signal)).eventId).toBe("only");
  expect((await plan.day(live, signal)).entries[0]?.block).toMatchObject({
    start: 1020,
    mode: "calendar",
    eventId: "only",
  });
  expect(port.write).toHaveBeenCalledTimes(1);
});
