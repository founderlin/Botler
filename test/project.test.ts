import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Project, resolve, sample } from "../packages/core/project.ts";
import { Store, uid } from "../packages/core/store.ts";
import type { Channel, Inbound } from "../packages/feishu/adapter.ts";
import type { Card } from "../packages/feishu/cards.ts";
import { Feedback } from "../packages/feishu/feedback.ts";
import type { FileHit } from "../packages/feishu/files.ts";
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
    typing: vi.fn(async (message: string) => `typing_${message}`),
    stopTyping: vi.fn(async (_message: string, _reaction: string) => {}),
    progress: vi.fn(async (_chat: string, _text: string) => "status_card"),
    discardProgress: vi.fn(async (_message: string) => {}),
    replace: vi.fn(async (_message: string, _card: Card) => {}),
    members: vi.fn(async () => members),
    groupInfo: vi.fn(async () => ({ name: "试验群", members })),
    post: vi.fn(async (chat: string, card: Card) => {
      const message = uid();
      sent.push({ chat, card, message });
      return message;
    }),
    sendTask: vi.fn(async (_task: Task, _uuid: string, _reminder: boolean) => "group_card"),
    updateTask: vi.fn(async (_item: Task) => {}),
    participants: vi.fn(async () => ({ senders: ["ou_owner", "ou_1", "ou_2"], partial: false })),
    history: vi.fn(async (_from: number, _to: number) => ({ lines: ["样机周五交付"], partial: false })),
    searchFiles: vi.fn(async () => ({
      hits: [] as FileHit[],
      partial: false,
    })),
    originalFile: vi.fn<Channel["originalFile"]>(),
    forwardFile: vi.fn(async () => {}),
    downloadFile: vi.fn(async () => new ReadableStream<Uint8Array>()),
    transcript: vi.fn(async (_token: string) => ["会议摘要"]),
  };
  const analyze = vi.fn(async (_lines: string[]) => ({
    items: [
      { type: "decision" as const, title: "现场验收", why: "便于实测" },
      { type: "task" as const, title: "准备样机", person: "陈" },
    ],
    pending: ["预算待定"],
  }));
  const answer = vi.fn(async (_question: string, _lines: string[]) => "核对两份回执的任务编号。");
  const saveFile = vi.fn(async () => {});
  const inbox = new Inbox(
    db,
    scope,
    channel,
    pairing,
    analyze,
    answer,
    () => {},
    undefined,
    undefined,
    saveFile,
  );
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
    saveFile,
    inbox,
    project: inbox.project,
    scope,
    pairing,
    channel,
    analyze,
    answer,
    sent,
    event,
    send,
    group,
    click,
    current,
  };
}
describe("Feishu projects", () => {
  it("guides the owner in a second unlinked group without reading history or binding implicitly", async () => {
    const f = fixture();
    const second = { chat: "other", private: false };
    const e = f.event("给大家介绍一下自己", second);
    await f.inbox.receive(e);
    await f.inbox.receive(e);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]).toMatchObject({
      chat: "other",
      card: { text: expect.stringContaining("还没设为项目群") },
    });
    expect(f.sent[0]?.card.text).not.toContain("试验群");
    expect(f.answer).not.toHaveBeenCalled();
    expect(f.channel.history).not.toHaveBeenCalled();
    await f.click(0, "设为项目群", { ...second, actor: "ou_1" });
    await f.click(0, "设为项目群", { ...second, message: "forged" });
    await f.click(0, "设为项目群", { ...second, chat: "other_2" });
    await f.click(0, "设为项目群");
    expect(f.channel.groupInfo).not.toHaveBeenCalled();
    expect(f.scope.additional).toBeUndefined();
    await f.click(0, "设为项目群", second);
    await f.click(0, "设为项目群", second);
    expect(f.channel.groupInfo).toHaveBeenCalledExactlyOnceWith("other");
    expect(f.channel.replace).toHaveBeenCalledExactlyOnceWith(f.sent[0]?.message, {
      text: expect.stringContaining("本群已设为项目群"),
    });
    expect(f.scope.additional).toHaveLength(1);
    expect(f.scope.group).toBe("group");
    await f.send("给大家介绍一下自己", second);
    expect(f.answer).toHaveBeenCalledExactlyOnceWith("给大家介绍一下自己", []);
    expect(f.sent.at(-1)?.chat).toBe("other");
  });
  it("expires a setup card, accepts the owner's explicit command and never infers consent from a quote", async () => {
    const f = fixture(true);
    f.pairing.create();
    await f.send(`绑定 ${f.pairing.current}`);
    await f.send("不要设为项目群", f.group);
    f.db.clean(Date.now() + 601000);
    await f.click(1, "设为项目群", f.group);
    expect(f.channel.groupInfo).not.toHaveBeenCalled();
    expect(f.scope.group).toBeUndefined();
    await f.send("请将本群设置为项目群。", f.group);
    expect(f.scope.group).toBe("group");
    expect(f.sent.at(-1)?.card.text).toContain("本群已设为项目群");
  });
  it("confirms binding in the requesting group, deduplicates deliveries and never invokes AI", async () => {
    const f = fixture();
    const second = { chat: "other", private: false };
    await f.send("设为项目群", { ...second, actor: "ou_1" });
    expect(f.channel.groupInfo).not.toHaveBeenCalled();
    const request = f.event("设为项目群", second);
    await f.inbox.receive(request);
    await f.inbox.receive(request);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]).toMatchObject({
      chat: "other",
      card: { text: expect.stringContaining("已设为项目群") },
    });
    await f.send("设为项目群", second);
    expect(f.sent.at(-1)).toMatchObject({
      chat: "other",
      card: { text: expect.stringContaining("无需重复绑定") },
    });
    expect(f.scope.additional).toHaveLength(1);
    await f.send("切换项目群 试验群");
    expect(f.sent.at(-1)?.card.text).toContain("未找到唯一");
    await f.send("切换项目群 2");
    expect(f.scope.privateKey).toBe(f.scope.additional?.[0]?.key);
    expect(f.analyze).not.toHaveBeenCalled();
  });
  it("routes history, private approvals and callbacks by original group even after switching", async () => {
    const f = fixture();
    const second = { chat: "other", private: false };
    await f.send("设为项目群", second);
    await f.send("切换项目群 2");
    await f.send("派给 陈 第二组验收");
    const index = f.sent.length - 1;
    await f.send("切换项目群 1");
    await f.click(index, "保存并 @");
    expect(f.channel.sendTask).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(String),
      false,
      "other",
    );
    const key = f.scope.additional?.[0]?.key;
    if (!key) throw Error("missing second group");
    const item = f.db.list(key)[0];
    if (!item) throw Error("missing task");
    expect(f.db.list("real")).toHaveLength(0);
    const callback = {
      actor: "ou_1",
      message: "group_card",
      action: { id: item.id, rev: item.rev, action: "claim" as const },
    };
    await f.send("", { ...f.group, ...callback });
    expect(f.channel.updateTask).not.toHaveBeenCalled();
    await f.send("", { ...second, ...callback });
    expect(f.db.list(key)[0]).toMatchObject({ status: "claimed" });
    await f.send("任务", f.group);
    expect(f.sent.at(-1)?.card.text).not.toContain("第二组");
    await f.send("任务", second);
    expect(f.sent.at(-1)?.card.text).toContain("第二组");
    await f.send("整理今天", second);
    expect(f.channel.history).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      "other",
      expect.any(String),
    );
    expect(f.channel.members).toHaveBeenLastCalledWith("other");
    await f.click(-3, "保存决定");
    await f.send("决定", f.group);
    expect(f.sent.at(-1)?.card.text).not.toContain("现场验收");
    await f.send("决定", second);
    expect(f.sent.at(-1)?.card.text).toContain("现场验收");
  });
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
    expect(f.sent.filter((v) => v.chat === "group")).toHaveLength(1);
    expect(f.sent.at(-1)?.chat).toBe("dm");
    expect(f.analyze).not.toHaveBeenCalled();
    expect(f.channel.sendTask).not.toHaveBeenCalled();
  });
  it("explains missing access privately and allows another attempt", async () => {
    const f = fixture(true);
    f.pairing.create();
    await f.send(`绑定 ${f.pairing.current}`);
    f.channel.groupInfo.mockRejectedValueOnce(new Problem("members"));
    await expect(f.send("设为项目群", f.group)).rejects.toThrow("members");
    expect(f.sent.at(-1)?.chat).toBe("group");
    expect(f.sent.at(-2)?.chat).toBe("dm");
    expect(f.sent.at(-2)?.card.text).toContain("im:chat.members:read");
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
    expect(f.sent.map((r) => r.chat)).toEqual(["group", "other"]);
    expect(f.sent[1]?.card.buttons?.[0]?.value.action).toBe("linkGroup");
    await f.send("决定 私密安排｜只给我");
    await f.click(-1, "保存决定");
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
it("migrates once, quarantines interrupted POSTs and counts usage across restart and Beijing midnight", async () => {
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
  db.audit("inference", "", now);
  db.close();
  const again = new Store(path);
  try {
    expect(again.lookup("example", item.id)).toMatchObject({ delivery: "unknown" });
    expect(again.list("other")).toHaveLength(0);
    expect(again.usage(now)).toBe(1);
    for (let i = 0; i < 60; i++) again.audit("inference", "", now);
    expect(again.usage(now)).toBe(61);
    expect(again.usage(now + 2000)).toBe(0);
    again.audit("inference", "", now + 2000);
    expect(again.usage(now + 2000)).toBe(1);
  } finally {
    again.close();
  }
});
it("answers a participant question from the chosen group's metadata without draft extraction", async () => {
  const f = fixture();
  const q = "过去3天有哪些人参与了讨论？";
  await f.send(q, { ...f.group, actor: "ou_1" });
  expect(f.channel.participants).not.toHaveBeenCalled();
  await f.send(q, { ...f.group, message: "question" });
  expect(f.channel.participants).toHaveBeenCalledWith(
    "group",
    expect.any(Number),
    expect.any(Number),
    "question",
  );
  expect(f.sent.at(-1)).toMatchObject({
    chat: "group",
    card: { text: expect.stringContaining("3 人发言") },
  });
  await f.send("最近三天谁在群里发过言？");
  expect(f.sent.at(-1)).toMatchObject({
    chat: "dm",
    card: { text: expect.stringContaining("林、陈、吴") },
  });
  expect(f.analyze).not.toHaveBeenCalled();
  expect(f.db.list("real")).toHaveLength(0);
});

describe("Feishu question destinations", () => {
  it("answers in the originating group, even if private and desktop selections differ", async () => {
    const f = fixture();
    const other = { chat: "other", private: false };
    f.channel.groupInfo.mockResolvedValueOnce({ name: "二组", members: f.scope.members });
    await f.send("设为项目群", other);
    await f.send("切换项目群 2");
    f.scope.desktopKey = f.scope.key;
    f.sent.length = 0;
    const question = f.event("请问，如何核对两张回执？", f.group);
    await f.inbox.receive(question);
    await f.inbox.receive(question);
    await f.send("你能不能看到历史记录", other);
    await f.send("帮助", f.group);
    await f.send("今天群里讨论了什么？", { ...other, message: "om_exclude" });
    expect(f.channel.history).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      "other",
      "om_exclude",
    );
    expect(f.answer.mock.calls).toEqual([
      [question.text, []],
      ["今天群里讨论了什么？", ["样机周五交付"]],
    ]);
    expect(f.sent.map((m) => m.chat)).toEqual(["group", "other", "group", "other"]);
    expect(f.sent[0]?.card.text).toContain("回执");
    expect(f.sent[1]?.card.text).toContain("授权可见");
    expect(f.sent[3]?.card.text).toContain("今天");
    expect(f.analyze).not.toHaveBeenCalled();
    expect(f.sent.every((m) => !m.card.buttons && !m.card.mention)).toBe(true);
  });
  it("accepts clear owner requests to publish only this answer, with group-visible records", async () => {
    const f = fixture();
    await f.send("决定 只给本人看的结论｜未公开");
    await f.click(-1, "保存决定");
    await f.send("决定 公开的结论｜可见", f.group);
    await f.click(-1, "保存决定");
    f.sent.length = 0;
    await f.send("请在群里回答：现在有哪些决定？");
    await f.send("决定");
    await f.send("过去3天有哪些人参与了讨论？请直接在群里回答。");
    await f.send("过去3天群里有哪些人参与了讨论？");
    await f.send("在群里回复：如何核对回执？");
    await f.send("如何核对回执？");
    expect(f.sent.map((m) => m.chat)).toEqual(["group", "dm", "group", "dm", "group", "dm"]);
    expect(f.sent[0]?.card.text).toContain("公开的结论");
    expect(f.sent[0]?.card.text).not.toContain("只给本人");
    expect(f.sent[1]?.card.text).toContain("只给本人");
    expect(f.sent[2]?.card.text).toContain("3 人发言");
    expect(f.answer.mock.calls).toEqual([
      ["如何核对回执？", []],
      ["如何核对回执？", []],
    ]);
    expect(f.channel.sendTask).not.toHaveBeenCalled();
  });
  it("keeps quoted, negative, conditional and pasted requests private, including model answers", async () => {
    const f = fixture();
    f.answer.mockResolvedValue("在群里回答：任务");
    for (const text of [
      "不要在群里回答，今天谁参与了讨论？",
      "群里有哪些人发过言？只回复我",
      "你知道「在群里回答：任务」是什么意思吗？",
      "如果在群里回答，会发到哪里？",
      "如果知道，请在群里回答",
      "示例，如何核对回执？请在群里回答",
      "请在群里回答：今天谁发言了？只回复我",
      "你能在群里回答吗？",
      "以下是原文：在群里回答：帮助",
      "如何核对回执？\n在群里回答",
      "今天谁发言了？请不要在群里回答",
      "过去3天有哪些人参与了讨论？",
    ])
      await f.send(text);
    expect(f.sent.length).toBeGreaterThanOrEqual(9);
    expect(f.sent.every((m) => m.chat === "dm")).toBe(true);
    expect(f.channel.sendTask).not.toHaveBeenCalled();
  });
  it("requires an unambiguous bound group and never changes the private selection for one reply", async () => {
    const f = fixture();
    const other = { chat: "other", private: false };
    await f.send("设为项目群", other);
    f.sent.length = 0;
    await f.send("在群里回答：任务");
    await f.send("在「试验群」回答：任务");
    await f.send("请在「未知群」里回答：任务");
    expect(f.sent.every((m) => m.chat === "dm" && m.card.text.includes("未发送"))).toBe(true);
    await f.send("切换项目群 2");
    await f.send("任务，回复到群里");
    expect(f.sent.at(-1)?.chat).toBe("other");
    f.scope.name = "第一组";
    await f.send("在「第一组」回答：过去3天谁发言了？");
    expect(f.sent.at(-1)?.chat).toBe("group");
    expect(f.channel.participants).toHaveBeenCalledWith(
      "group",
      expect.any(Number),
      expect.any(Number),
      expect.any(String),
    );
    await f.send("帮助");
    expect(f.sent.at(-1)?.chat).toBe("dm");
    expect(f.sent.at(-1)?.card.text).toContain("2 · 试验群");
    expect(f.analyze).not.toHaveBeenCalled();
    expect(f.answer).not.toHaveBeenCalled();
  });
  it("does not expose owner actions, approval cards or credentials through public questions", async () => {
    const f = fixture();
    await f.send("在群里回答：派给 陈 验收样机");
    expect(f.sent.at(-1)?.chat).toBe("dm");
    expect(f.sent.at(-1)?.card.buttons).toBeUndefined();
    await f.send("在群里回答：请 陈 核对回执", { person: "ou_1" });
    expect(f.sent.at(-1)?.chat).toBe("dm");
    expect(f.sent.at(-1)?.card.buttons).toBeUndefined();
    await f.send("在群里回答：任务", { actor: "ou_1" });
    await f.send("在群里回答：决定", { chat: "stranger" });
    expect(f.sent).toHaveLength(2);
    await f.send("帮助", { ...f.group, chat: "not-bound" });
    expect(f.sent.at(-1)?.card.buttons?.map((b) => b.value.action)).toEqual(["linkGroup"]);
    await f.send("怎么核对回执？", { ...f.group, actor: "ou_1" });
    expect(f.sent.at(-1)?.chat).toBe("group");
    expect(f.answer).not.toHaveBeenCalled();
    f.answer.mockRejectedValueOnce(new Problem("login"));
    await f.send("怎么核对回执？", f.group);
    expect(f.sent.at(-1)?.chat).toBe("group");
    expect(f.sent.at(-1)?.card.text).not.toMatch(/ChatGPT|登录/);
    f.channel.participants.mockRejectedValueOnce(new Problem("history"));
    await f.send("过去3天有哪些人参与了讨论？", f.group);
    expect(f.sent.at(-1)).toMatchObject({
      chat: "group",
      card: { text: expect.stringContaining("没有可读") },
    });
    f.channel.members.mockResolvedValueOnce(f.scope.members.filter((m) => m.id !== "ou_owner"));
    await f.send("在群里回答：任务");
    expect(f.sent.at(-1)?.chat).toBe("dm");
    expect(f.sent.at(-1)?.card.text).toContain("权限");
    expect(f.channel.sendTask).not.toHaveBeenCalled();
  });
  it("keeps review actions private and answers discussion follow-ups in place", async () => {
    const f = fixture();
    await f.send("整理今天", f.group);
    expect(f.sent.map((m) => m.chat)).toEqual(["dm", "dm", "group"]);
    expect(f.sent[2]?.card.buttons).toBeUndefined();
    expect(f.sent[2]?.card.text).toContain("预算待定");
    expect(f.sent[2]?.card.text).not.toContain("准备样机");
    expect(f.channel.sendTask).not.toHaveBeenCalled();
    await f.send("总结一下群里的发言", f.group);
    expect(f.sent.at(-1)).toMatchObject({
      chat: "group",
      card: { text: expect.stringContaining("过去3天") },
    });
    expect(f.answer).toHaveBeenCalledWith("总结一下群里的发言", ["样机周五交付"]);
  });
});

describe("read-only conversation analysis", () => {
  it.each([
    "对历史对话内容进行总结",
    "对历史对话内容进行总",
    "把前面的讨论提炼成三点",
    "最近群里聊得最多的是什么",
    "回顾一下近三天的沟通",
    "历史 聊天记录总结",
    "总结一下",
    "谁参与了讨论，分别说了什么？",
    "过去24小时的聊天记录了有哪些todo事项？",
    "昨天讨论中的分歧是什么？",
    "总结本周群聊",
    "Summarize our group chat",
  ])("sends the original request and real excerpts to the answer provider for %s", async (text) => {
    const f = fixture();
    f.answer.mockResolvedValueOnce("样机的交付时间为周五。");
    await f.send(text, { ...f.group, message: "om_q" });
    expect(f.channel.history).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      "group",
      "om_q",
    );
    expect(f.answer).toHaveBeenCalledWith(text, ["样机周五交付"]);
    expect(f.analyze).not.toHaveBeenCalled();
    expect(f.channel.participants).not.toHaveBeenCalled();
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]?.chat).toBe("group");
    expect(f.sent[0]?.card.text).toContain("样机的交付时间为周五。");
    expect(f.sent[0]?.card.text).toContain("1 条可见群聊文字");
    expect(f.sent[0]?.card.buttons).toBeUndefined();
    expect(f.db.list(f.scope.key)).toEqual([]);
  });
  it("uses 72 hours by default, labels partial evidence, and keeps a DM summary private", async () => {
    const f = fixture();
    f.channel.history.mockResolvedValueOnce({
      lines: Array.from({ length: 40 }, (_, i) => String(i).padStart(2, "0") + "a".repeat(498)),
      partial: false,
    });
    await f.send("对历史对话内容进行总结");
    const [from, to] = f.channel.history.mock.calls[0] ?? [];
    expect(Number(to) - Number(from)).toBe(72 * 3600000);
    const used = f.answer.mock.calls[0]?.[1];
    expect(used?.at(-1)).toMatch(/^39a/);
    expect(used?.length).toBe(15);
    expect(f.sent).toHaveLength(1);
    expect(f.sent[0]?.chat).toBe("dm");
    expect(f.sent[0]?.card.text).toContain("试验群 · 过去3天 · 15 条可见群聊文字 · 仅部分记录");
  });
  it("keeps scopes separate and avoids a model call on missing or unauthorized evidence", async () => {
    const f = fixture();
    await f.send("帮我总结所有群的历史对话", f.group);
    await f.send("总结我和你的私聊记录");
    await f.send("总结最近31天的讨论");
    await f.send("回顾本群讨论", { ...f.group, actor: "ou_1" });
    expect(f.channel.history).not.toHaveBeenCalled();
    f.channel.history.mockResolvedValueOnce({ lines: [], partial: false });
    await f.send("总结本群的消息", f.group);
    expect(f.sent.at(-1)?.card.text).toContain("没有找到可供分析的群聊文字");
    f.channel.history.mockRejectedValueOnce(new Problem("history"));
    await f.send("总结本群的消息");
    expect(f.sent.at(-1)?.card.text).toContain("权限");
    expect(f.sent.map((m) => m.chat)).toEqual(["group", "dm", "dm", "group", "group", "dm"]);
    expect(f.analyze).not.toHaveBeenCalled();
    expect(f.answer).not.toHaveBeenCalled();
  });
  it("does not treat ordinary requests or pasted text as draft commands or as permission to fetch history", async () => {
    const f = fixture();
    for (const text of [
      "用一句话解释验收标准",
      "帮我概括以下对话：能否周五发货？可以。",
      "如何总结聊天记录？",
      "不读取群聊历史，解释一下回执的含义",
    ]) {
      await f.send(text);
      expect(f.answer).toHaveBeenLastCalledWith(text, []);
    }
    expect(f.channel.history).not.toHaveBeenCalled();
    expect(f.analyze).not.toHaveBeenCalled();
    await f.send("派给 陈 总结本周讨论", f.group);
    expect(f.sent.at(-1)?.chat).toBe("dm");
    expect(f.sent.at(-1)?.card.buttons?.some((b) => b.value.action === "save")).toBe(true);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe("Feishu receipts and working cards", () => {
  afterEach(() => vi.useRealTimers());

  it("reacts to a paired owner's queued message at once, exactly once, with no flash for a quick result", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const e = f.event("任务", f.group);
    const gate = deferred<void>();
    const pending = f.inbox.receive(e, async (run) => {
      await gate.promise;
      await run();
    });
    expect(f.channel.typing).toHaveBeenCalledWith(e.message);
    await f.inbox.receive(e);
    expect(f.channel.typing).toHaveBeenCalledTimes(1);
    expect(f.sent).toEqual([]);
    gate.resolve();
    await pending;
    await vi.advanceTimersByTimeAsync(2000);
    expect(f.channel.progress).not.toHaveBeenCalled();
    expect(f.sent).toHaveLength(1);
    expect(f.channel.stopTyping).toHaveBeenCalledWith(e.message, `typing_${e.message}`);
    expect(f.db.get("feedback:real", z.unknown())).toBeUndefined();
  });

  it("shows a single delayed history preview, then replaces it with the real answer in the same group", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const model = deferred<string>();
    f.answer.mockReturnValueOnce(model.promise);
    const request = f.send("对历史对话内容进行总结", f.group);
    await vi.advanceTimersByTimeAsync(1199);
    expect(f.channel.progress).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(f.channel.progress).toHaveBeenCalledWith("group", "正在整理群聊…");
    await vi.advanceTimersByTimeAsync(12000);
    expect(f.channel.progress).toHaveBeenCalledOnce();
    model.resolve("样机周五交付。");
    await request;
    expect(f.channel.replace).toHaveBeenCalledWith("status_card", {
      text: expect.stringContaining("样机周五交付。"),
    });
    expect(f.channel.replace).toHaveBeenCalledOnce();
    expect(f.channel.stopTyping).toHaveBeenCalledOnce();
    expect(f.sent).toEqual([]);
  });

  it("still answers in private if emoji permission is missing, and waits for the in-flight placeholder", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const model = deferred<string>();
    const posted = deferred<string>();
    f.answer.mockReturnValueOnce(model.promise);
    f.channel.progress.mockReturnValueOnce(posted.promise);
    f.channel.typing.mockRejectedValueOnce(new Problem("deliveryPermission"));
    const request = f.send("怎么验证自动重连？");
    await vi.advanceTimersByTimeAsync(1400);
    expect(f.channel.progress).toHaveBeenCalledWith("dm", "正在输入…");
    model.resolve("重启后检查连接。");
    await vi.advanceTimersByTimeAsync(100);
    expect(f.sent).toHaveLength(0);
    posted.resolve("late_card");
    await request;
    expect(f.channel.replace).toHaveBeenCalledWith("late_card", { text: "重启后检查连接。" });
    expect(f.channel.stopTyping).not.toHaveBeenCalled();
    expect(f.sent).toHaveLength(0);
  });

  it("keeps a private draft out of a group progress card and does not infer again", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const gate = deferred<void>();
    const original = f.analyze.getMockImplementation();
    if (!original) throw Error("missing analysis fixture");
    f.analyze.mockImplementationOnce(async (lines) => {
      await gate.promise;
      return original(lines);
    });
    const request = f.send("整理今天", f.group);
    await vi.advanceTimersByTimeAsync(1300);
    expect(f.channel.progress).toHaveBeenCalledWith("group", "正在整理草稿…");
    gate.resolve();
    await request;
    expect(f.sent.map((m) => m.chat)).toEqual(["dm", "dm"]);
    expect(f.channel.replace).toHaveBeenCalledOnce();
    expect(f.channel.replace.mock.calls[0]?.[1].text).toContain("草稿私发");
    expect(f.channel.replace.mock.calls[0]?.[1].buttons).toBeUndefined();
    expect(f.analyze).toHaveBeenCalledOnce();
  });

  it("replaces progress with a timeout error, preserves the scoped chat and removes the reaction", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const model = deferred<string>();
    f.answer.mockReturnValueOnce(model.promise);
    const pending = f.send("什么时候上线？", f.group);
    await vi.advanceTimersByTimeAsync(1300);
    model.reject(new Problem("timeout"));
    await pending;
    expect(f.channel.replace).toHaveBeenCalledWith("status_card", {
      text: expect.stringContaining("超时"),
    });
    expect(f.channel.stopTyping).toHaveBeenCalledOnce();
    expect(f.sent).toHaveLength(0);
  });

  it("does not react to unrelated users, unbound groups or card callbacks", async () => {
    const f = fixture();
    await f.send("任务", { actor: "ou_unknown" });
    await f.send("任务", { ...f.group, actor: "ou_unknown" });
    await f.send("任务", { ...f.group, chat: "oc_elsewhere" });
    await f.send("", { ...f.group, action: { action: "claim", id: "x", rev: 1 } });
    expect(f.channel.typing).not.toHaveBeenCalled();
    expect(f.channel.progress).not.toHaveBeenCalled();
    await f.send("任务", { ...f.group, actor: "ou_1" });
    expect(f.channel.typing).toHaveBeenCalledOnce();
    expect(f.answer).not.toHaveBeenCalled();
  });

  it("does not repeat an answer when a PATCH acknowledgement is lost", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const model = deferred<string>();
    f.answer.mockReturnValueOnce(model.promise);
    f.channel.replace.mockRejectedValueOnce(new Problem("timeout"));
    const pending = f.send("如何复验？");
    await vi.advanceTimersByTimeAsync(1300);
    model.resolve("请查登录状态。");
    await pending;
    expect(f.channel.replace.mock.calls).toEqual([
      ["status_card", { text: "请查登录状态。" }],
      ["status_card", { text: "请查登录状态。" }],
    ]);
    expect(f.sent).toHaveLength(0);
    expect(f.channel.stopTyping).toHaveBeenCalledOnce();
  });

  it("posts once after a rejected edit and discards only the bot's temporary card", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const model = deferred<string>();
    f.answer.mockReturnValueOnce(model.promise);
    f.channel.replace.mockRejectedValueOnce(new Problem("deliveryPermission"));
    const request = f.send("请问目前进展如何？", f.group);
    await vi.advanceTimersByTimeAsync(1400);
    model.resolve("已复测。");
    await request;
    expect(f.sent).toMatchObject([{ chat: "group", card: { text: "已复测。" } }]);
    expect(f.channel.discardProgress).toHaveBeenCalledExactlyOnceWith("status_card");
    expect(f.channel.stopTyping).toHaveBeenCalledOnce();
  });

  it("never posts a second answer after two uncertain updates and does not recall the answer", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const model = deferred<string>();
    f.answer.mockReturnValueOnce(model.promise);
    f.channel.replace.mockRejectedValue(new Problem("unknown"));
    const request = f.send("还有什么问题？");
    await vi.advanceTimersByTimeAsync(1400);
    model.resolve("需要复测。");
    await expect(request).rejects.toThrow("unknown");
    expect(f.channel.replace).toHaveBeenCalledTimes(2);
    expect(f.sent).toEqual([]);
    expect(f.channel.discardProgress).not.toHaveBeenCalled();
    expect(f.channel.stopTyping).toHaveBeenCalledOnce();
    await Feedback.recover(f.db, f.channel, "real");
    expect(f.channel.replace).toHaveBeenCalledTimes(2);
  });

  it("answers normally if posting progress fails and never displays a public placeholder for a DM", async () => {
    vi.useFakeTimers();
    const f = fixture();
    const model = deferred<string>();
    f.answer.mockReturnValueOnce(model.promise);
    f.channel.progress.mockRejectedValueOnce(new Problem("network"));
    const request = f.send("怎样开始验收？");
    await vi.advanceTimersByTimeAsync(1400);
    model.resolve("先检查样机。");
    await request;
    expect(f.channel.progress).toHaveBeenCalledExactlyOnceWith("dm", "正在输入…");
    expect(f.sent).toMatchObject([{ chat: "dm", card: { text: "先检查样机。" } }]);
    expect(f.channel.replace).not.toHaveBeenCalled();
    expect(f.channel.stopTyping).toHaveBeenCalledOnce();
  });

  it("cleans interrupted work on reconnect without posting messages or re-running the model", async () => {
    const f = fixture();
    f.db.put("feedback:real", { om_prompt: { card: "om_pending", reaction: "reaction_xyz" } });
    await Feedback.recover(f.db, f.channel, "elsewhere");
    expect(f.channel.stopTyping).not.toHaveBeenCalled();
    await Feedback.recover(f.db, f.channel, "real");
    await Feedback.recover(f.db, f.channel, "real");
    expect(f.channel.stopTyping).toHaveBeenCalledWith("om_prompt", "reaction_xyz");
    expect(f.channel.stopTyping).toHaveBeenCalledOnce();
    expect(f.channel.replace).toHaveBeenCalledWith("om_pending", {
      text: expect.stringContaining("已中断"),
    });
    expect(f.channel.replace).toHaveBeenCalledOnce();
    expect(f.answer).not.toHaveBeenCalled();
    expect(f.sent).toHaveLength(0);
  });
});

describe("private file actions", () => {
  const video: FileHit = {
    at: Date.now() - 60000,
    title: "样机测试.mp4",
    sender: "ou_1",
    message: "om_source",
    fingerprint: "b".repeat(64),
    resource: { kind: "video", key: "file_test", nativeImage: false },
    source: "https://applink.feishu.cn/client/chat/open?openChatId=group&position=27",
  };
  function files() {
    const f = fixture();
    f.channel.searchFiles.mockResolvedValue({ hits: [video], partial: false });
    f.channel.originalFile.mockResolvedValue(video);
    return f;
  }
  it("keeps downloads private and the source link in the group, bound to the original project after a switch", async () => {
    const f = files();
    await f.send("最近的视频在哪儿？", f.group);
    expect(f.channel.searchFiles).toHaveBeenCalledWith(
      "group",
      expect.objectContaining({ kind: "video", latest: true }),
      expect.any(String),
    );
    expect(f.sent.map((row) => row.chat)).toEqual(["dm", "group"]);
    expect(f.sent[1]?.card.buttons).toBeUndefined();
    expect(f.sent[1]?.card.links?.[0]?.url).toBe(video.source);
    expect(f.sent[1]?.card.text).not.toContain(video.title);
    expect(f.sent[0]?.card.text).toContain(video.title);
    expect(f.channel.forwardFile).not.toHaveBeenCalled();
    expect(f.answer).not.toHaveBeenCalled();
    expect(f.analyze).not.toHaveBeenCalled();
    f.scope.additional = [{ group: "other", key: "second", members: f.scope.members, name: "另一个群" }];
    await f.send("切换项目群 2");
    await f.click(0, "转到私聊", { private: false });
    await f.click(0, "转到私聊", { private: false });
    expect(f.channel.forwardFile).toHaveBeenCalledExactlyOnceWith(
      "group",
      "om_source",
      "ou_owner",
      expect.any(String),
    );
    await f.click(0, "存到 Bolter", { private: false });
    await f.click(0, "存到 Bolter", { private: false });
    expect(f.saveFile).toHaveBeenCalledExactlyOnceWith("real", video, expect.any(Function));
    expect(f.scope.privateKey).toBe("second");
  });
  it("rejects unbound senders, tampered messages, stale membership, and callbacks outside the owner's DM", async () => {
    const f = files();
    await f.send("找视频", { ...f.group, actor: "ou_1" });
    await f.send("找视频", { actor: "ou_1" });
    expect(f.channel.searchFiles).not.toHaveBeenCalled();
    await f.send("找视频");
    const offer = f.sent.length - 1;
    await f.click(offer, "转到私聊", { message: "other" });
    await f.click(offer, "转到私聊", { actor: "ou_1" });
    await f.click(offer, "转到私聊", f.group);
    f.channel.members.mockResolvedValueOnce([]);
    await f.click(offer, "转到私聊");
    f.db.clean(Date.now() + 31 * 60000);
    await f.click(offer, "转到私聊");
    expect(f.channel.originalFile).not.toHaveBeenCalled();
    expect(f.channel.forwardFile).not.toHaveBeenCalled();
  });
  it("does not repeat uncertain sends and refuses withdrawn resources", async () => {
    const f = files();
    await f.send("找视频");
    f.channel.originalFile.mockRejectedValueOnce(new Problem("sourceUnavailable"));
    await f.click(0, "存到 Bolter");
    expect(f.saveFile).not.toHaveBeenCalled();
    expect(f.sent.at(-1)?.card.text).toContain("撤回");
    f.channel.forwardFile.mockRejectedValueOnce(new Problem("timeout"));
    await f.click(0, "转到私聊");
    await f.click(0, "转到私聊");
    expect(f.channel.forwardFile).toHaveBeenCalledTimes(1);
  });
  it("accepts a one-off named group in DM without changing the default", async () => {
    const f = files();
    f.scope.additional = [{ key: "two", name: "另一个群", group: "other", members: f.scope.members }];
    await f.send("「另一个群」最近的视频在哪儿？");
    expect(f.channel.searchFiles).toHaveBeenCalledWith(
      "other",
      expect.objectContaining({ kind: "video", keyword: "" }),
      expect.any(String),
    );
    expect(f.scope.privateKey).toBeUndefined();
    expect(f.sent[0]?.chat).toBe("dm");
    expect(f.sent[0]?.card.text).toContain("另一个群");
    await f.send("「无权访问」找文件");
    expect(f.channel.searchFiles).toHaveBeenCalledTimes(1);
  });
});
