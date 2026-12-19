import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BotlerMethods, type WorkAction, type WorkFields } from "@pibot/botler-contract";
import { openDatabase, runMigrations } from "@pibot/storage";
import { afterEach, describe, expect, it } from "vitest";
import { demoWork } from "../src/demo.ts";
import { proposeWork } from "../src/propose.ts";
import { OwnerRelay, ReminderQueue } from "../src/relay.ts";
import { nextShanghaiMorning } from "../src/schedule.ts";
import { WorkStore } from "../src/store.ts";

const deadline = "2026-12-18T07:00:00.000Z";
const actionTime = "2026-12-18T03:00:00.000Z";
const task: WorkFields = {
  title: "二号线 OCR 验证排期",
  project: "二号线 OCR",
  deadline,
  latestAction: actionTime,
  dependency: "等待陈宁确认停线窗口",
  followUp: "窗口确认或继续等待将影响交付",
  stopCondition: "本人确认排期已发",
  owner: "",
  recipient: "客户",
};
const text = "帮我盯一下二号线 OCR 验证排期，周五下午三点前要发给客户，等陈宁确认停线窗口。";
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const release of cleanups.splice(0)) release();
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "botler-sqlite-"));
  const file = join(root, "work.db");
  let now = new Date("2026-12-16T01:00:00.000Z");
  let db = openDatabase(file);
  runMigrations(db);
  let store = new WorkStore(db, () => now);
  cleanups.push(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const create = (fields = task) =>
    store.create({ fields, original: text, operationId: randomUUID() }).detail.item;
  const act = (id: string, action: WorkAction, draft?: string) =>
    store.act({
      id,
      action,
      draft,
      operationId: randomUUID(),
      expectedVersion: store.detail(id).item.version,
    });
  return {
    get db() {
      return db;
    },
    get store() {
      return store;
    },
    advance(iso: string) {
      now = new Date(iso);
    },
    restart() {
      db.close();
      db = openDatabase(file);
      runMigrations(db);
      store = new WorkStore(db, () => now);
    },
    create,
    act,
  };
}

// Applying the full upstream migration history can take several seconds under the full suite.
describe("Botler work acceptance", { timeout: 30_000 }, () => {
  it("T01 and T10 pre-fills W17 and uses one work id for a repeated confirm", async () => {
    const f = fixture();
    const result = await proposeWork(
      text,
      async (prompt, input) => {
        expect(input).toBe(text);
        expect(prompt).toContain("Friday 2026-12-18");
        return {
          status: "proposed",
          fields: { ...task, deadline: "2026-12-18T15:00", latestAction: "2026-12-18T11:00" },
          ambiguous: ["recipient"],
        };
      },
      new Date("2026-12-16T01:00:00.000Z"),
      new AbortController().signal,
    );
    expect(result).toMatchObject({ status: "proposed", fields: task, ambiguous: ["recipient"] });
    expect(f.store.list({}).items).toHaveLength(0);
    if (result.status !== "proposed") throw new Error("Expected proposal");
    const input = { fields: result.fields, original: text, operationId: randomUUID() };
    const first = f.store.create(input);
    expect(f.store.create(input)).toEqual({ ...first, outcome: "duplicate" });
    expect(f.store.list({}).items).toHaveLength(1);
    expect(BotlerMethods["botler.work.list"].result.safeParse(f.store.list({})).success).toBe(true);
  });

  it("keeps usable model fields when optional values are null or a timestamp has a zone suffix", async () => {
    const result = await proposeWork(
      text,
      async () => ({
        status: "proposed",
        fields: {
          title: task.title,
          project: null,
          deadline: "2026-12-18T15:00:00Z",
          latestAction: "2026-12-18T11:00",
          dependency: task.dependency,
          owner: null,
          recipient: "客户",
        },
      }),
      new Date("2026-12-16T01:00:00.000Z"),
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      status: "proposed",
      fields: {
        title: task.title,
        project: "",
        deadline: null,
        latestAction: task.latestAction,
        dependency: task.dependency,
        owner: "",
        recipient: "客户",
      },
      ambiguous: ["deadline", "recipient"],
    });
  });

  it("uses the next occurrence of an explicit weekday deadline, including later the same day", async () => {
    const model = async () => ({
      status: "proposed",
      fields: { title: task.title, deadline: "2026-12-25T15:00", recipient: "客户" },
    });
    const signal = new AbortController().signal;
    const before = await proposeWork(text, model, new Date("2026-12-18T06:00:00Z"), signal);
    const after = await proposeWork(text, model, new Date("2026-12-18T08:00:00Z"), signal);
    expect(before).toMatchObject({ fields: { deadline, stopCondition: "本人确认已发" } });
    expect(after).toMatchObject({ fields: { deadline: "2026-12-25T07:00:00.000Z" } });
  });

  it("T02 saves manual work offline and lets ordinary conversation pass through", async () => {
    const signal = new AbortController().signal;
    const now = new Date("2026-12-16T01:00:00.000Z");
    expect(await proposeWork(text, undefined, now, signal)).toEqual({ status: "manual" });
    expect(
      await proposeWork(
        text,
        async () => {
          throw new Error("offline");
        },
        now,
        signal,
      ),
    ).toEqual({ status: "manual" });
    expect(
      await proposeWork(
        "今天上海冷吗？",
        async () => {
          throw new Error("Unexpected call");
        },
        now,
        signal,
      ),
    ).toEqual({ status: "chat" });
    const f = fixture();
    const item = f.create();
    expect(f.store.detail(item.id).item.title).toBe(task.title);
    expect(f.act(item.id, "complete").detail.item.status).toBe("done");
  });

  it("T03, T05 and T06 preserve deadline, draft and watch through restart and window confirmation", () => {
    const f = fixture();
    const item = f.create();
    const waiting = f.act(item.id, "wait", "本人修改的排期草稿").detail;
    expect(waiting.item).toMatchObject({ status: "waiting", deadline, latestAction: actionTime });
    expect(f.store.nextWake()).toBe("2026-12-17T01:00:00.000Z");
    f.restart();
    expect(f.store.detail(item.id)).toEqual(waiting);
    const review = f.act(item.id, "confirm_window").detail;
    expect(review.item).toMatchObject({ status: "review", deadline });
    expect(review).toMatchObject({ draft: "本人修改的排期草稿", windowConfirmed: true });
  });

  it("T07 and T10 emit the first reminder once and the deadline reminder once", () => {
    const f = fixture();
    const item = f.create();
    f.act(item.id, "wait");
    f.advance("2026-12-18T02:59:59.000Z");
    expect(f.store.checkDue()).toEqual([]);
    f.advance(actionTime);
    expect(f.store.checkDue()).toEqual([item.id]);
    f.restart();
    expect(f.store.checkDue()).toEqual([]);
    expect(f.store.list({}).reminders).toBe(1);
    f.advance(deadline);
    expect(f.store.checkDue()).toEqual([item.id]);
    expect(f.store.checkDue()).toEqual([]);
    const reminders = f.store
      .detail(item.id)
      .activity.filter(({ kind }) => kind === "latest_action" || kind === "deadline");
    expect(reminders.map(({ kind }) => kind)).toEqual(["deadline", "latest_action"]);
  });

  it("T08, T09 and T12 stop W17 after a user decision and keep on-site validation independent", () => {
    const f = fixture();
    const item = f.create();
    const validation = f.create({ ...task, title: "二号线 OCR · 现场验证" });
    const waiting = f.act(item.id, "wait").detail.item;
    const late = {
      id: item.id,
      action: "confirm_window" as const,
      expectedVersion: waiting.version,
      operationId: randomUUID(),
    };
    f.advance(actionTime);
    expect(f.store.checkDue()).toEqual([item.id, validation.id]);
    f.act(item.id, "complete");
    expect(f.store.act(late).outcome).toBe("stale");
    expect(f.act(item.id, "confirm_window").outcome).toBe("invalid");
    f.restart();
    f.advance(deadline);
    expect(f.store.checkDue()).toEqual([validation.id]);
    expect(f.store.detail(item.id).item).toMatchObject({
      status: "done",
      currentReminder: null,
      nextCheck: null,
    });
    expect(f.store.detail(validation.id).item.status).toBe("active");
  });

  it("T11 stops returning revoked evidence and leaves an auditable decision", () => {
    const f = fixture();
    const item = f.create();
    const grantId = f.store.detail(item.id).evidence[0]?.grantId;
    if (!grantId) throw new Error("Expected an evidence grant");
    const operation = {
      id: item.id,
      grantId,
      expectedVersion: item.version,
      operationId: randomUUID(),
    };
    expect(f.store.revoke(operation).outcome).toBe("applied");
    f.restart();
    expect(f.store.revoke(operation).outcome).toBe("duplicate");
    expect(f.store.detail(item.id).evidence[0]).toMatchObject({ text: null, revoked: true });
    expect(f.store.detail(item.id).activity[0]?.kind).toBe("revoked");
  });

  it("pauses until explicit resume and skips the weekend in Shanghai", () => {
    const f = fixture();
    const item = f.create();
    f.act(item.id, "wait");
    f.act(item.id, "pause");
    f.advance(deadline);
    expect(f.store.checkDue()).toEqual([]);
    expect(f.act(item.id, "resume").detail.item.status).toBe("waiting");
    expect(f.store.checkDue()).toEqual([item.id]);
    expect(nextShanghaiMorning(new Date(deadline))).toBe("2026-12-21T01:00:00.000Z");
  });

  it("keeps the fixed examples out of real work and records a bracket decision", () => {
    const f = fixture();
    const examples = demoWork("zh", new Date("2026-12-16T01:00:00.000Z"));
    expect(f.store.seedDemo(examples)).toBe(true);
    expect(f.store.seedDemo(examples)).toBe(false);
    expect(f.store.list({}).items).toEqual([]);
    const bracket = f.store.list({ demo: true }).items.find((item) => item.status === "decision");
    if (!bracket) throw new Error("Expected example decision");
    expect(f.store.detail(bracket.id).evidence).toHaveLength(3);
    const held = f.act(bracket.id, "hold").detail;
    expect(held.item.status).toBe("waiting");
    expect(held.draft).toContain("暂缓冻结");
    expect(held.activity[0]?.kind).toBe("held");
  });
});

describe("Botler 0.0.9", () => {
  it("preserves edits on a simulated reply and keeps examples off the real clock", () => {
    const f = fixture();
    const examples = demoWork("zh", new Date("2026-12-17T01:00:00Z"));
    f.store.seedDemo(examples);
    const demo = f.store.list({ demo: true });
    const lookup = (name: string) => {
      const found = demo.items.find((i) => i.scenario === name);
      if (!found) throw new Error(name);
      return found.id;
    };
    const a = lookup("bracket"),
      w = lookup("schedule");
    const corrected = f.act(a, "correct_sample").detail;
    expect(corrected.item.deadline).toBe("2026-12-17T03:00:00.000Z");
    expect(corrected.item.scenario).toBe("corrected");
    expect(corrected.item.dependency).toContain("撤回");
    expect(f.act(a, "hold").detail.item.status).toBe("waiting");
    expect(f.act(a, "submit_review").detail.item.status).toBe("review");
    expect(f.act(a, "release").detail.item.status).toBe("done");
    f.act(w, "wait", "保留我写的 200 张照片");
    f.advance("2027-01-01T00:00:00Z");
    expect(f.store.nextWake()).toBeNull();
    expect(f.store.checkDue()).toEqual([]);
    const review = f.act(w, "confirm_window").detail;
    expect(review.draft).toContain("200 张照片");
    expect(review.draft).toContain("14:00");
    expect(f.act(w, "sent").outcome).toBe("invalid");
    expect(f.act(w, "approve").detail.item.approved).toBe(true);
    expect(f.act(w, "sent", "changed since approval").outcome).toBe("invalid");
    expect(f.act(w, "sent").detail.item.status).toBe("done");
    expect(f.store.detail(lookup("site")).item.status).toBe("waiting");
    const real = f.create();
    f.store.seedDemo(examples, true);
    expect(f.store.list({}).items.map((i) => i.id)).toEqual([real.id]);
    expect(f.store.list({ demo: true }).items).toHaveLength(4);
  });
  it("links meetings, rejects stale corrections and revokes evidence on removal", () => {
    const f = fixture(),
      id = randomUUID(),
      topicId = randomUUID();
    expect(f.store.addMaterial({ id, kind: "meeting", title: "试制会", body: "原始记录" }).ok).toBe(
      true,
    );
    const detail = f.store.create({
      fields: task,
      meetingId: id,
      topicId,
      operationId: randomUUID(),
    }).detail;
    expect(detail.item.topicId).toBe(topicId);
    const grantId = detail.evidence[0]?.grantId;
    if (!grantId) throw new Error("missing evidence");
    const correction = {
      id: detail.item.id,
      grantId,
      expectedVersion: detail.item.version,
      text: "更正",
      operationId: randomUUID(),
    };
    expect(f.store.correct(correction).detail.evidence[0]?.text).toBe("更正");
    expect(f.store.correct({ ...correction, operationId: randomUUID() }).outcome).toBe("stale");
    expect(f.store.removeMaterial(id).ok).toBe(true);
    expect(f.store.detail(detail.item.id).evidence[0]).toMatchObject({ text: null, revoked: true });
    expect(f.store.materials({ kind: "meeting" }).items).toEqual([]);
  });
  it("defers a reminder once without changing the deadline", () => {
    const f = fixture(),
      item = f.create();
    f.advance(actionTime);
    f.store.checkDue();
    expect(f.act(item.id, "snooze").detail.item.currentReminder).toBeNull();
    f.advance("2026-12-18T03:29:00.000Z");
    expect(f.store.checkDue()).toEqual([]);
    f.advance("2026-12-18T03:30:00.000Z");
    expect(f.store.checkDue()).toEqual([item.id]);
    expect(f.store.detail(item.id).item.deadline).toBe(deadline);
    expect(f.store.checkDue()).toEqual([]);
  });
  it("S3 binds one endpoint, deduplicates across restarts, accepts only current owner confirmations", async () => {
    const f = fixture(),
      owner = randomUUID();
    const relay = new OwnerRelay();
    const sent: string[] = [];
    let connected = false;
    let uncertain = false;
    let desktop = 0;
    relay.port = {
      targets: () => [{ id: owner, label: "owner", connected }],
      send: async (target, body, valid) => {
        if (!valid() || target !== owner) throw Error("invalid target");
        sent.push(body);
        if (uncertain) throw Error("network timeout");
        return "test-feishu-receipt";
      },
    };
    function queue() {
      return new ReminderQueue(
        f.db,
        relay,
        async () => {
          desktop++;
          return true;
        },
        () => {},
        () => false,
        () => {
          throw Error("unexpected error");
        },
      );
    }
    const flush = async (q: ReminderQueue) => {
      q.wake();
      q.wake();
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(q.idle()).toBe(true);
    };
    function bind(id: string, primary: "feishu" | "desktop") {
      return (
        f.store.route({
          id,
          operationId: randomUUID(),
          binding: { target: owner, primary },
          expectedVersion: f.store.detail(id).item.version,
        }).detail.route?.code ?? ""
      );
    }
    const a = f.create(),
      b = f.create(),
      c = f.create(),
      d = f.create();
    const codeA = bind(a.id, "desktop");
    const codeB = bind(b.id, "feishu");
    bind(c.id, "feishu");
    bind(d.id, "feishu");
    f.advance(actionTime);
    f.store.checkDue();
    const q = queue();
    await flush(q);
    expect(desktop).toBe(1);
    expect(sent).toHaveLength(0);
    expect(f.store.confirm(randomUUID(), codeA, false)).toBe(false);
    expect(f.store.confirm(owner, codeA, true)).toBe(false);
    expect(f.store.confirm(owner, codeA, false)).toBe(true);
    expect(f.store.confirm(owner, codeA, false)).toBe(false);
    f.act(c.id, "complete");
    bind(d.id, "desktop");
    connected = true;
    await flush(q);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain(codeB);
    expect(sent[0]).not.toContain(task.title);
    expect(sent[0]).not.toContain("陈宁");
    expect(f.store.detail(b.id).deliveries[0]).toMatchObject({
      state: "accepted",
      receipt: "test-feishu-receipt",
    });
    expect(f.store.detail(b.id).item.status).toBe("active");
    expect(f.store.detail(d.id).deliveries[0]?.state).toBe("cancelled");
    bind(b.id, "desktop");
    expect(f.store.confirm(owner, codeB, false)).toBe(false);
    f.act(b.id, "complete");
    f.act(d.id, "complete");
    q.dispose();
    f.restart();
    const q2 = queue();
    f.advance(deadline);
    expect(f.store.checkDue()).toEqual([]);
    await flush(q2);
    expect(sent).toHaveLength(1);
    expect(desktop).toBe(1);
    uncertain = true;
    const unknown = f.create();
    bind(unknown.id, "feishu");
    f.store.checkDue();
    await flush(q2);
    await flush(q2);
    expect(f.store.detail(unknown.id).deliveries[0]?.state).toBe("unknown");
    expect(sent).toHaveLength(2);
    q2.dispose();
  });

  it("S4 compares granted A R2 sources, withdraws mismatches and preserves the promised deadline", () => {
    const f = fixture();
    const transcripts = [
      "A 样机 R2 用 C1，机身深 86 mm，不含接头。周四 11 点前我定支架能不能冻结。",
      "周五 10 点的 DEMO 实拍用这台 A 样机 R2，支架冻结后才能确认实拍。",
      "A 样机 R2 的机身安装深度上限是 78 mm，接头另计。支架冻结后出图。",
    ];
    const meetingIds = transcripts.map((body, i) => {
      const id = randomUUID();
      f.store.addMaterial({ kind: "meeting", id, title: "评审" + i, body });
      return id;
    });
    const input = {
      meetingIds,
      operationId: randomUUID(),
      title: "A 样机支架",
      deadline: "2026-12-17T03:00:00.000Z",
      topicId: randomUUID(),
    };
    const first = f.store.review(input);
    expect(
      BotlerMethods["botler.work.review"].result.parse(first).detail.item.review,
    ).toMatchObject({ depth: 86, limit: 78, delta: 8, result: "gap", shoot: true, drawing: true });
    const id = first.detail.item.id;
    expect(
      f.store.review({ ...input, operationId: randomUUID(), meetingIds: [...meetingIds].reverse() })
        .detail.item.id,
    ).toBe(id);
    expect(f.store.list({}).items).toHaveLength(1);
    const source = first.detail.evidence.find((e) => e.meetingTitle === "评审0");
    if (!source?.text) throw Error("no source");
    const grantId = source.grantId;
    function correct(text: string) {
      return f.store.correct({
        id,
        grantId,
        text,
        operationId: randomUUID(),
        expectedVersion: f.store.detail(id).item.version,
      }).detail.item;
    }
    expect(correct(source.text.replace("86", "91")).review?.delta).toBe(13);
    expect(correct(source.text.replace("不含接头", "含接头")).review?.delta).toBeNull();
    expect(correct(source.text.replace("A 样机", "B 样机")).review).toMatchObject({
      result: "mismatch",
      delta: null,
      shoot: true,
      drawing: true,
    });
    f.restart();
    expect(f.store.detail(id).item).toMatchObject({
      deadline: input.deadline,
      topicId: input.topicId,
      review: { delta: null },
    });
    f.store.removeMaterial(meetingIds[2] ?? "");
    const detail = f.store.detail(id);
    expect(detail.item.review).toMatchObject({
      result: "revoked",
      delta: null,
      drawing: false,
      shoot: true,
    });
    expect(JSON.stringify(detail)).not.toContain("78 mm");
    expect(f.act(id, "hold").outcome).toBe("applied");
    expect(f.act(id, "submit_review").outcome).toBe("applied");
    expect(f.act(id, "release").detail.item.status).toBe("done");
  });
});
