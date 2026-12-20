import { expect, it, vi } from "vitest";
import { participantQuery, participationText, speakers } from "../packages/feishu/participants.ts";

it("resolves rolling hours separately from Beijing calendar days", () => {
  const now = Date.parse("2026-12-20T01:00:00+08:00");
  for (const s of ["过去3天有哪些人参与了讨论？", "最近三天谁发言了", "近72小时群里有几个人发了消息"])
    expect(participantQuery(s, now)).toMatchObject({ from: now - 72 * 3600000, to: now });
  expect(participantQuery("昨天谁发言了", now)).toMatchObject({
    from: now - 25 * 3600000,
    to: now - 3600000,
  });
  expect(participantQuery("最近31天谁发言了", now)?.hint).toBeTruthy();
  expect(participantQuery("请陈参与讨论")).toBeUndefined();
});
it("follows chat pagination and thread replies, filtering unrelated, deleted, duplicate, app and query messages", async () => {
  const row = (message_id: string, who: string) => ({
    message_id,
    sender: { id: who, sender_type: "user" },
    chat_id: "g",
    create_time: "2000",
    msg_type: "image",
  });
  const get = vi
    .fn()
    .mockResolvedValueOnce({
      data: {
        has_more: true,
        page_token: "page2",
        items: [
          { ...row("a", "u1"), thread_id: "thread1" },
          row("q", "owner"),
          { ...row("b", "u3"), deleted: true },
          { ...row("c", "u4"), chat_id: "other" },
          { ...row("d", "u5"), create_time: 999 },
          { ...row("e", "u6"), sender: { sender_type: "app" } },
        ],
      },
    })
    .mockResolvedValueOnce({ data: { has_more: false, items: [row("f", "u2"), row("a", "u1")] } })
    .mockResolvedValueOnce({ data: { has_more: false, items: [row("g", "u7")] } });
  expect(await speakers(get, "g", 1000, 3000, "q")).toEqual({
    senders: ["u1", "u2", "u7"],
    partial: false,
  });
  expect(get.mock.calls[1]?.[0]).toContain("page_token=page2");
  expect(get.mock.calls[2]?.[0]).toContain("container_id=thread1");
});
it("distinguishes missing permissions, incomplete data and no visible senders", async () => {
  await expect(
    speakers(
      async () => {
        throw Error();
      },
      "g",
      1,
      2,
      "q",
    ),
  ).rejects.toThrow("history");
  const result = await speakers(async () => ({ data: { has_more: true, items: [] } }), "g", 1, 2, "q");
  expect(participationText("今天", result, [])).toContain("不完整");
  expect(participationText("今天", { partial: false, senders: [] }, [])).toContain("未找到");
});

it("uses Beijing weeks and separates a content request from attendance", () => {
  const now = Date.parse("2026-12-20T01:00:00+08:00");
  expect(participantQuery("这周谁在群里发过言", now)).toMatchObject({
    from: Date.parse("2026-12-14T00:00:00+08:00"),
    to: now,
  });
  expect(participantQuery("上周谁发言了", now)).toMatchObject({
    from: Date.parse("2026-12-07T00:00:00+08:00"),
    to: Date.parse("2026-12-14T00:00:00+08:00"),
  });
  expect(participantQuery("谁参与了讨论，各自有哪些观点", now)).toBeUndefined();
});
