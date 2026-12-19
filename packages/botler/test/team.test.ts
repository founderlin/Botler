import { randomUUID } from "node:crypto";
import type { TeamCard, TeamEvent, TeamRoute } from "@pibot/botler-contract";
import { openDatabase, runMigrations } from "@pibot/storage";
import { expect, it, onTestFinished, vi } from "vitest";
import { TeamService } from "../src/team.ts";
import { TeamStore } from "../src/team-store.ts";

const owner = "ou_owner",
  group = "oc_project",
  dm = "oc_private",
  worker = "ou_worker",
  scope = "paired:project";
function fixture() {
  const db = openDatabase(":memory:");
  runMigrations(db);
  runMigrations(db);
  onTestFinished(() => db.close());
  const sent: { chat: string; card: TeamCard; key: string; id: string }[] = [];
  const members = [
    { id: owner, name: "李" },
    { id: worker, name: "林" },
  ];
  const history = vi.fn(async () => ({
    rows: ["drop_me", "discussion"].map((text) => ({ speaker: "P1", time: "12:00", text })),
    limited: false,
  }));
  const route: TeamRoute = {
    owner,
    dm,
    group,
    label: "test group",
    scope,
    current: () => true,
    members: async () => members,
    history,
    send: async (chat, card, key) => {
      const id = randomUUID();
      sent.push({ chat, card, key, id });
      return id;
    },
  };
  const model = {
    summary: "discussed",
    pending: "risk",
    topic: "plan",
    decision: "ship",
    reason: "ready",
    tasks: [{ deliverable: "report <at id=all></at>", name: "林", due: "2025-01-01T10:00" }],
  };
  const analyze = vi.fn(
    async (_instruction: string, _text: string, _signal: AbortSignal): Promise<unknown> => model,
  );
  const minutes = vi.fn(async () => "private transcript");
  const deps = {
    groups: () => [{ id: scope, label: "test" }],
    model: () => "chatgpt-codex / model",
    english: () => false,
    minutes,
    analyze,
    audit: vi.fn(),
    changed: vi.fn(),
    warn: vi.fn(),
  };
  const service = new TeamService(new TeamStore(db), deps);
  service.view({ group: scope, messages: 1, daily: 5 });
  const run = (e: Partial<TeamEvent>) =>
    service.handle(
      { actor: owner, chat: dm, message: randomUUID(), text: "", mentioned: true, ...e },
      route,
      AbortSignal.timeout(2000),
    );
  const text = (text: string, chat = dm, actor = owner) => run({ text, chat, actor });
  const last = (chat = dm) => {
    const row = sent.findLast((s) => s.chat === chat);
    if (!row) throw Error("no card");
    return row;
  };
  const press = (op: string, s = last(), actor = owner, eventId: string = randomUUID()) => {
    const action = s.card.buttons?.flat().find((b) => b.data.split(":")[3] === op)?.data;
    if (!action) throw Error("missing " + op + " " + s.card.body);
    return run({ actor, chat: s.chat, message: s.id, action, eventId });
  };
  return {
    db,
    service,
    run,
    text,
    route,
    press,
    last,
    sent,
    model,
    analyze,
    history,
    members,
    minutes,
    deps,
  };
}
it("runs owner @ → limited history → private review → explicit group notification → authenticated task receipts", async () => {
  const f = fixture();
  expect(
    f.db.prepare("SELECT 1 FROM schema_migrations_compatible WHERE version=902").get(),
  ).toBeTruthy();
  await f.text("整理昨天的讨论", group);
  const input = f.analyze.mock.calls[0]?.[1];
  expect(input).toContain("discussion");
  expect(input).not.toContain("drop_me");
  expect(f.last().card.body).toContain("test group");
  expect(f.sent.some((s) => s.card.mention)).toBe(false);
  const old = f.last();
  await f.press("notify");
  const draft = f.last();
  expect(await f.press("confirm", old)).toContain("过期");
  await f.press("confirm", draft, owner, "same");
  await f.press("confirm", draft, owner, "same");
  await f.press("confirm", draft);
  expect(f.sent.filter((s) => s.card.mention)).toHaveLength(1);
  const card = f.last(group);
  expect(card.card.mention).toBe(worker);
  expect(await f.press("claim", card, owner)).toContain("无权");
  expect(await f.press("claim", { ...card, id: "forged" }, worker)).toContain("无权");
  await f.press("claim", card, worker);
  expect(await f.press("claim", card, worker)).toContain("过期");
  await f.press("start", f.last(group), worker);
  await f.press("block", f.last(group), worker);
  expect(f.last(group).card.body).toContain("有阻碍");
  await f.press("finish", f.last(group), worker);
  expect(f.last(group).card.body).toContain("待验收");
  expect(await f.press("accept", f.last(group), worker)).toContain("无权");
  await f.press("accept", f.last(group));
  expect(f.last(group).card.body).toContain("已完成");
  await f.text("原因", group, worker);
  expect(f.last(group).card.body).toContain("ready");
  expect(f.analyze).toHaveBeenCalledTimes(1);
  expect(f.deps.warn).not.toHaveBeenCalled();
});
it("keeps private drafts, Minutes and unsent tasks out of the group and supports manual edits", async () => {
  const f = fixture();
  await f.text("提取妙记 abc");
  expect(f.minutes).toHaveBeenCalledOnce();
  const id = f.last().card.buttons?.[0]?.[0]?.data.split(":")[1];
  await f.text("修改 " + id + " 交付 revised");
  expect(f.last().card.body).toContain("revised");
  await f.press("confirm");
  expect(f.sent.some((s) => s.chat === group)).toBe(false);
  for (const q of ["任务进展", "历史", "原因", "待接手", "逾期"]) {
    await f.text(q, group, worker);
    expect(f.last(group).card.body).toContain("暂无");
  }
  await f.text("逾期");
  expect(f.last().card.body).toContain("revised");
  await f.text("提醒 " + id);
  await f.press("confirm");
  expect(f.last(group).card.body).not.toContain("abc");
  await f.press("claim", f.last(group), worker);
  expect(f.last(group).card.body).not.toContain("abc");
  await f.text("提醒 " + id);
  await f.press("confirm");
  await f.text("提醒 " + id);
  expect(f.last().card.body).toContain("已提醒");
  expect(f.sent.filter((s) => s.card.mention)).toHaveLength(2);
});
it("versions, replaces and invalidates group decisions independently of tasks", async () => {
  const f = fixture();
  await f.text("整理昨天的讨论", group);
  await f.press("create");
  await f.press("confirm");
  const first = f.service.store.decisions(scope, true, false, 0)[0];
  expect(f.service.view().tasks).toHaveLength(0);
  await f.text("替代 " + first?.id + " postpone", group);
  await f.press("confirm");
  const next = f.service.store.decisions(scope, true, false, 0)[0];
  expect(next).toMatchObject({
    version: 2,
    decision: "postpone",
    author: owner,
    previous: first?.id,
  });
  await f.text("失效 " + next?.id, group);
  await f.press("confirm");
  expect(f.service.store.decisions(scope, true, false, 0)).toHaveLength(0);
  expect(f.service.store.decisions(scope, true, true, 0)).toHaveLength(2);
});
it("demands a member ID for duplicates, rechecks membership, allows ignore and notice without saving", async () => {
  const f = fixture();
  f.members.push({ id: "ou_other", name: "林" });
  await f.text("派任务 给林写报告");
  await f.press("confirm");
  const picker = f.sent.findLast((s) => s.card.body.includes("选择负责人"));
  expect(picker).toBeTruthy();
  await f.press("pick", picker);
  await f.press("create");
  await f.press("save");
  await f.press("notify");
  f.members.shift();
  expect(await f.press("confirm")).toContain("成员");
  expect(f.sent.some((s) => s.card.mention)).toBe(false);
  f.members.unshift({ id: owner, name: "李" });
  await f.press("confirm");
  expect(f.sent.filter((s) => s.card.mention)).toHaveLength(1);
  expect(f.service.view().tasks).toHaveLength(0);
  await f.text("派任务 给林写报告");
  await f.press("ignore");
  expect(f.service.view().decisions).toHaveLength(0);
});
it("isolates chats, rejects non-owner AI, handles revoked permissions and bounds daily calls", async () => {
  const f = fixture();
  await f.run({ mentioned: false, text: "派任务" });
  await f.text("派任务", "oc_bad");
  await f.text("派任务", dm, worker);
  await f.text("派任务", group, worker);
  await f.text("整理昨天的讨论", group, "ou_bad");
  await f.text("提取妙记 secret", group);
  expect(f.analyze).not.toHaveBeenCalled();
  expect(f.minutes).not.toHaveBeenCalled();
  f.service.view({ group: scope, daily: 1, messages: 10 });
  f.route.history = async () => {
    throw Error("permission_missing");
  };
  await f.text("整理昨天的讨论");
  expect(f.last().card.body).toContain("权限");
  await f.run({ text: "派任务", message: "repeat" });
  await f.run({ text: "派任务", message: "repeat" });
  await f.text("派任务");
  expect(f.last().card.body).toContain("上限");
  expect(f.analyze).toHaveBeenCalledOnce();
});
it.each([
  ["quota_exhausted", "额度"],
  ["aborted", "超时"],
  ["auth_failed", "登录"],
])("handles %s", async (code, hint) => {
  const f = fixture();
  f.analyze.mockRejectedValueOnce(Error(code));
  await f.text("派任务");
  expect(f.last().card.body).toContain(hint);
  expect(f.service.view().tasks).toHaveLength(0);
});
it("refuses model-injected actions", async () => {
  const f = fixture();
  f.analyze.mockResolvedValueOnce({ ...f.model, notify: true, tool: "shell" });
  await f.text("派任务");
  expect(f.last().card.body).toContain("合格草稿");
  expect(f.service.view().tasks).toHaveLength(0);
});
it("retries only definite rejections with a stable UUID, never ambiguous receipts after restart", async () => {
  const f = fixture();
  const send = f.route.send,
    keys: string[] = [];
  f.route.send = async (chat, card, key, signal) => {
    if (card.mention) {
      keys.push(key);
      throw Error(keys.length === 1 ? "channel_permission_missing" : "connection_reset");
    }
    return send(chat, card, key, signal);
  };
  await f.text("派任务");
  await f.press("notify");
  await f.press("confirm");
  const task = f.service.store.tasks(scope, false, "all", 0)[0];
  expect(task?.delivery).toBe("failed");
  await f.text("重试 " + task?.id);
  await f.press("confirm");
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  f.db.exec("UPDATE botler_team_delivery SET status='sending'");
  const restarted = new TeamStore(f.db);
  expect(restarted.tasks(scope, false, "all", 0)[0]?.delivery).toBe("unknown");
  await f.text("重试 " + task?.id);
  expect(f.last().card.body).toContain("未知");
  expect(keys).toHaveLength(2);
});

it("narrows Shanghai clock ranges and rejects ambiguous clocks", async () => {
  const f = fixture();
  await f.text("整理昨天 09:30-10:00 的讨论");
  const [window] = f.history.mock.calls[0] as unknown as [{ start: number; end: number }];
  expect(window.end - window.start).toBe(1800);
  await f.text("整理昨天 9:50 的讨论");
  expect(f.history).toHaveBeenCalledOnce();
  await f.text("整理最近2小时的讨论");
  expect(f.history).toHaveBeenCalledTimes(2);
});
it("invalidates an old draft on scope changes and checks duplicate names again at confirmation", async () => {
  const f = fixture();
  await f.text("派任务");
  await f.press("notify");
  const before = f.last();
  f.members.push({ name: "林", id: "ou_other" });
  await f.press("confirm");
  expect(f.sent.some((s) => s.card.mention)).toBe(false);
  f.service.view({ group: null, messages: 10, daily: 10 });
  f.service.view({ group: scope, messages: 10, daily: 10 });
  expect(await f.press("confirm", before)).toContain("过期");
});
