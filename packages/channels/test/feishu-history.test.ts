import { FeishuJoinedAt } from "@pibot/channels-contract";
import { botGroupHistory, historyWindow, joinTime } from "@pibot/feishu-mcp";
import { describe, expect, it, vi } from "vitest";

const joined = "2026-12-19T14:55";
const end = joinTime(joined);
const now = Date.parse("2026-12-19T16:20:00+08:00");
const signal = AbortSignal.timeout(30000);
const extract = (_: string, text: string) => text;
const entry = (id: string, seconds: number, content: string) => ({
  chat_id: "oc_fixture",
  message_id: id,
  sender: { id: "ou_user", sender_type: "user" },
  msg_type: "text",
  body: { content },
  create_time: String(seconds * 1000),
});
describe("Feishu group history", () => {
  it("recognizes group requests, including before a configured join minute", () => {
    expect(FeishuJoinedAt.parse(joined)).toBe(joined);
    for (const text of [
      "总结一下群里的发言",
      "你能不能看到历史记录",
      "帮我分析这个群的聊天记录",
      "review the group history",
    ])
      expect(historyWindow(text, undefined, now)).toMatchObject({ end: now / 1000 + 1 });
    for (const text of [
      "总结一下你入群前的发言",
      "回溯加入飞书群以前的聊天记录",
      "回顾你加入这个群之前的讨论",
      "summarize before you joined",
    ])
      expect(historyWindow(text, joined, now)).toEqual({ end });
    expect(historyWindow("回溯你入群以前的聊天记录", undefined, now)).toBe("needTime");
    for (const text of [
      "你好",
      "总结一下文档",
      "不要读取历史消息",
      "请不要读取历史消息",
      "总结昨天会议的内容",
      "查一下另一个群的记录",
      "/help",
      "帮我看看私聊的历史记录",
    ])
      expect(historyWindow(text, joined, now)).toBeUndefined();
  });
  it("uses Shanghai days and refuses malformed ranges", () => {
    const start = joinTime("2026-12-18T00:00");
    for (const date of ["昨天", "2026-12-18", "12月18日"])
      expect(historyWindow(`总结${date}群里的发言`, joined, now)).toEqual({
        start,
        end: start + 86400,
      });
    expect(historyWindow("读取2026-02-30的聊天记录", joined, now)).toBe("invalid");
    expect(historyWindow("总结上周的群聊记录", joined, now)).toEqual({
      start: joinTime("2026-12-07T00:00"),
      end: joinTime("2026-12-14T00:00"),
    });
  });
  it("pages back across the join time, filtering the trigger, duplicates, deleted messages and bots", async () => {
    const useful = entry("a", end - 90, "decision");
    const get = vi
      .fn()
      .mockResolvedValueOnce({
        code: 0,
        data: {
          items: [
            entry("t", end - 10, "trigger"),
            entry("b", end, "after"),
            useful,
            { ...entry("e", end - 10, "edited"), deleted: true },
          ],
          has_more: true,
          page_token: "a +/=",
        },
      })
      .mockResolvedValueOnce({
        code: 0,
        data: {
          items: [
            useful,
            { ...entry("bot", end - 100, "echo"), sender: { sender_type: "app" } },
            entry("c", end - 180, "initial"),
          ],
          has_more: false,
        },
      });
    const history = await botGroupHistory(
      get,
      extract,
      "ou_bot",
      "oc_fixture",
      { end, omit: "t" },
      signal,
    );
    expect(history.rows.map((m) => m.text)).toEqual(["initial", "decision"]);
    expect(JSON.stringify(history)).not.toContain("ou_user");
    const params = new URL(get.mock.calls[1]?.[0], "https://example.invalid").searchParams;
    expect(params.get("container_id")).toBe("oc_fixture");
    expect(params.get("page_token")).toBe("a +/=");
    expect(params.get("end_time")).toBe(String(end));
    expect(params.has("start_time")).toBe(false);
  });
  it("bounds input and rejects invalid pages and unrelated chats", async () => {
    const load = (data: unknown) =>
      botGroupHistory(
        async () => ({ code: 0, data }),
        extract,
        undefined,
        "oc_fixture",
        { end },
        signal,
      );
    await expect(load({ has_more: true, items: [] })).rejects.toThrow();
    await expect(
      load({
        has_more: false,
        items: [{ ...entry("a", end - 20, "secret"), chat_id: "oc_other" }],
      }),
    ).rejects.toThrow("messaging_request_failed");
    const clipped = await load({ has_more: false, items: [entry("a", end - 1, "x".repeat(4000))] });
    expect(clipped.limited).toBe(true);
    expect(clipped.rows[0]?.text).toHaveLength(1500);
  });
});
