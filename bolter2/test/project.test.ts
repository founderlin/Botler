import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Project, resolve, sample } from "../packages/core/project.ts";
import { Store, uid } from "../packages/core/store.ts";
import type { Inbound } from "../packages/feishu/adapter.ts";
import type { Card } from "../packages/feishu/cards.ts";
import { Inbox, Pairing } from "../packages/feishu/inbox.ts";
import { Problem, type Scope, type Task } from "../packages/protocol/index.ts";

const disposers: Array<() => void> = [];
afterEach(() => {
  for (const close of disposers.splice(0)) close();
});
function fixture(unpaired = false) {
  const db = new Store(":memory:");
  disposers.push(() => db.close());
  const members = [
    { id: "ou_owner", name: "林" },
    { id: "ou_1", name: "陈" },
    { id: "ou_2", name: "吴" },
  ];
  const scope: Scope = unpaired
    ? { key: "real", members: [] }
    : { key: "real", owner: "ou_owner", dm: "dm", group: "group", name: "试验群", members };
  const pairing = new Pairing();
  const sent: { chat: string; card: Card; message: string }[] = [];
  const channel = {
    members: vi.fn(async () => members),
    groupInfo: vi.fn(async () => ({ name: "试验群", members })),
    post: vi.fn(async (chat: string, card: Card) => {
      const message = uid();
      sent.push({ chat, card, message });
      return message;
    }),
    sendTask: vi.fn(async (_task: Task, _uuid: string, _reminder: boolean) => "group_card"),
    updateTask: vi.fn(async (_item: Task) => {}),
    history: vi.fn(async (_from: number, _to: number) => ["样机周五交付"]),
    transcript: vi.fn(async (_token: string) => ["会议摘要"]),
  };
  const analyze = vi.fn(async (_lines: string[]) => ({
    items: [
      { type: "decision" as const, title: "现场验收", why: "便于实测" },
      { type: "task" as const, title: "准备样机", person: "陈" },
    ],
    pending: ["预算待定"],
  }));
  const inbox = new Inbox(db, scope, channel, pairing, analyze, () => {});
  const event = (text: string, opts: Partial<Inbound> = {}): Inbound => ({
    text,
    event: uid(),
    message: uid(),
    chat: "dm",
    actor: "ou_owner",
    private: true,
    ...opts,
  });
  const send = (text: string, opts?: Partial<Inbound>) => inbox.receive(event(text, opts));
  const group = { chat: "group", private: false };
  const click = async (index: number, label: string, opts?: Partial<Inbound>) => {
    const card = sent.at(index);
    const action = card?.card.buttons?.find((b) => b.label === label)?.value;
    if (!action || !card) throw Error(`button not found ${label}`);
    await send("", { message: card.message, action, ...opts });
  };
  function current() {
    return db.list(scope.key).find((t) => t.type === "task");
  }
  return {
    db,
    inbox,
    project: inbox.project,
    scope,
    pairing,
    channel,
    analyze,
    sent,
    event,
    send,
    group,
    click,
    current,
  };
}
describe("one Feishu group", () => {
  it("binds in a private chat, verifies the owner and never switches groups on a later message", async () => {
    const f = fixture(true);
    f.pairing.create();
    const code = `绑定 ${f.pairing.current}`;
    await f.send(code, f.group);
    expect(f.scope.owner).toBeUndefined();
    await f.send(code);
    await f.send("设为项目群", { ...f.group, actor: "ou_1" });
    expect(f.scope.group).toBeUndefined();
    await f.send("设为项目群", f.group);
    await f.send("设为项目群", { ...f.group, chat: "new" });
    expect(f.scope.group).toBe("group");
    expect(f.pairing.verify(code)).toBe(false);
  });
  it("only acknowledges a fresh private callback from the owner once, with no model call", async () => {
    const f = fixture(true);
    f.pairing.create();
    await f.send(`绑定 ${f.pairing.current}`);
    await f.click(0, "验证卡片", { actor: "ou_1" });
    await f.click(0, "验证卡片", f.group);
    await f.click(0, "验证卡片", { message: "forged" });
    expect(f.sent).toHaveLength(1);
    expect(f.scope.cardVerifiedAt).toBeUndefined();
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 600001);
    try {
      await f.click(0, "验证卡片");
    } finally {
      now.mockRestore();
    }
    expect(f.scope.cardVerifiedAt).toBeUndefined();
    await f.send("检查连接");
    await f.click(0, "验证卡片");
    expect(f.scope.cardVerifiedAt).toBeUndefined();
    await f.click(1, "验证卡片", { private: false });
    await f.click(1, "验证卡片", { private: false });
    expect(f.scope.cardVerifiedAt).toBeGreaterThan(0);
    expect(f.sent).toHaveLength(3);
    await f.send("设为项目群", f.group);
    await f.send("检查连接");
    expect(f.scope.cardVerifiedAt).toBeUndefined();
    expect(f.sent.every((v) => v.chat === "dm")).toBe(true);
    expect(f.analyze).not.toHaveBeenCalled();
    expect(f.channel.sendTask).not.toHaveBeenCalled();
  });
  it("explains missing access privately and allows another attempt", async () => {
    const f = fixture(true);
    f.pairing.create();
    await f.send(`绑定 ${f.pairing.current}`);
    f.channel.groupInfo.mockRejectedValueOnce(new Problem("members"));
    await expect(f.send("设为项目群", f.group)).rejects.toThrow("members");
    expect(f.sent.at(-1)?.chat).toBe("dm");
    expect(f.sent.at(-1)?.card.text).toContain("im:chat.members:read");
    expect(f.scope.group).toBeUndefined();
    await f.send("设为项目群", f.group);
    expect(f.scope.group).toBe("group");
  });
  it("keeps private items out of group queries and ignores untrusted inputs", async () => {
    const f = fixture();
    await f.send("整理今天", { ...f.group, actor: "ou_2" });
    await f.send("整理今天", { ...f.group, chat: "other" });
    await f.send("整理今天", { chat: "unknown" });
    expect(f.analyze).not.toHaveBeenCalled();
    await f.send("决定 私密安排｜只给我");
    await f.click(0, "保存决定");
    await f.send("决定", { ...f.group, actor: "ou_1" });
    expect(f.sent.at(-1)?.card.text).not.toContain("私密");
    await f.send("原因 私密");
    expect(f.sent.at(-1)?.card.text).toContain("只给我");
  });
  it("previews, edits and sends exactly once, accepts only valid card and actor transitions", async () => {
    const f = fixture();
    const e = f.event("派给 陈 核对清单", f.group);
    await f.inbox.receive(e);
    await f.inbox.receive(e);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]?.chat).toBe("dm");
    expect(f.current()).toBeUndefined();
    const id = f.sent[0]?.card.buttons?.[0]?.value.id;
    await f.send(`修改 ${id} 现场核对清单｜陈｜2026-12-25`);
    await f.click(0, "保存并 @");
    expect(f.channel.sendTask).not.toHaveBeenCalled();
    await f.click(1, "保存并 @");
    await f.click(1, "保存并 @");
    expect(f.channel.sendTask).toHaveBeenCalledTimes(1);
    expect(f.current()).toMatchObject({ title: "现场核对清单", due: "2026-12-25", status: "notified" });
    const act = async (
      action: "claim" | "start" | "submit" | "accept" | "block",
      actor = "ou_1",
      message = "group_card",
    ) => {
      const t = f.current();
      if (!t) throw Error("missing");
      await f.send("", { ...f.group, actor, message, action: { id: t.id, rev: t.rev, action } });
    };
    await act("claim", "ou_2");
    await act("claim", "ou_1", "wrong");
    expect(f.current()?.status).toBe("notified");
    await act("claim");
    await act("claim");
    await act("block");
    expect(f.current()?.status).toBe("blocked");
    await act("start");
    await act("submit");
    await act("accept");
    expect(f.current()?.status).toBe("review");
    await act("accept", "ou_owner");
    expect(f.current()?.status).toBe("done");
    expect(f.channel.updateTask).toHaveBeenCalledTimes(5);
  });
  it("only creates the selected drafts, supports decision history and expiry", async () => {
    const f = fixture();
    await f.send("整理最近2小时", f.group);
    expect(f.channel.history).toHaveBeenCalledOnce();
    expect(f.analyze).toHaveBeenCalledWith(["样机周五交付"]);
    expect(f.sent[2]?.card.text).toContain("预算待定");
    await f.click(1, "忽略");
    await f.click(0, "保存决定");
    expect(f.current()).toBeUndefined();
    const id = f.db.list("real")[0]?.id;
    await f.send(`替代 ${id} 改为远程验收｜减少差旅`, f.group);
    await f.click(-1, "保存决定");
    const first = f.db.list("real", 20, 0, "decision", true, "current");
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ version: 2, previous: id, author: "ou_owner" });
    await f.send(`失效 ${first[0]?.id}`, f.group);
    await f.click(-1, "确认失效");
    expect(f.db.list("real", 20, 0, "decision", true, "current")).toHaveLength(0);
    await f.send("历史", f.group);
    expect(f.sent.at(-1)?.card.text).toContain("现场验收");
  });
  it("rechecks group membership before approval, disambiguates by id and keeps save silent", async () => {
    const f = fixture();
    const members = [...f.scope.members, { id: "ou_3", name: "陈" }];
    expect(resolve(members, "陈")).toBeUndefined();
    f.channel.members.mockResolvedValue(members);
    await f.send("派给 陈 验收");
    await f.click(0, "陈 · ou_1");
    f.channel.members.mockResolvedValue(members.filter((m) => m.id !== "ou_1"));
    await f.click(1, "保存并 @");
    expect(f.channel.sendTask).not.toHaveBeenCalled();
    f.channel.members.mockResolvedValue(members);
    await f.click(-1, "陈 · ou_3");
    await f.click(-1, "仅保存");
    expect(f.current()?.assignee.id).toBe("ou_3");
    expect(f.current()?.status).toBe("pending");
    expect(f.channel.sendTask).not.toHaveBeenCalled();
  });
  it.each(["network", "deliveryPermission", "credentials"] as const)(
    "retries a definite %s rejection with the same uuid, requires confirmation for reminders",
    async (code) => {
      const f = fixture();
      f.channel.sendTask.mockRejectedValueOnce(new Problem(code));
      await f.send("派给 陈 核对");
      await f.click(0, "保存并 @");
      const row = f.current();
      if (!row) throw Error("missing");
      expect(row.delivery).toBe("failed");
      await f.project.act({ id: row.id, rev: row.rev, action: "notify" }, "ou_owner");
      expect(f.channel.sendTask.mock.calls[1]?.[1]).toBe(f.channel.sendTask.mock.calls[0]?.[1]);
      await f.send(`提醒 ${row.id}`);
      expect(f.channel.sendTask).toHaveBeenCalledTimes(2);
      await f.click(-1, "确认提醒并 @");
      await f.send(`提醒 ${row.id}`);
      await f.click(-1, "确认提醒并 @");
      expect(f.channel.sendTask).toHaveBeenCalledTimes(3);
    },
  );
  it("accepts only owner-provided minutes in a direct chat", async () => {
    const f = fixture();
    await f.send("https://abc.feishu.cn/minutes/abc123", f.group);
    expect(f.channel.transcript).not.toHaveBeenCalled();
    await f.send("https://abc.feishu.cn/minutes/abc123");
    expect(f.channel.transcript).toHaveBeenCalledWith("abc123");
    expect(f.analyze).toHaveBeenCalledWith(["会议摘要"]);
  });
});
it("migrates once, quarantines interrupted POSTs and persists caps across restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bolter-test-"));
  disposers.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "test.sqlite");
  const db = new Store(path);
  const scope = sample(false);
  const project = new Project(db, scope, undefined);
  project.seed(false);
  const item = db.list("example").find((v) => v.type === "task");
  if (!item) throw Error("missing");
  db.save("example", { ...item, delivery: "sending" });
  const now = Date.parse("2026-12-04T15:59:59Z");
  db.reserve(1, now);
  db.close();
  const again = new Store(path);
  try {
    expect(again.lookup("example", item.id)).toMatchObject({ delivery: "unknown" });
    expect(again.list("other")).toHaveLength(0);
    expect(() => again.reserve(1, now)).toThrow("limit");
    expect(() => again.reserve(1, now + 2000)).not.toThrow();
  } finally {
    again.close();
  }
});
