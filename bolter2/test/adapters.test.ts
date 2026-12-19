import { zstdDecompressSync } from "node:zlib";
import { expect, it, vi } from "vitest";
import { mapModelError, parseAnalysis, parseAnswer, Subscription } from "../packages/agent/index.ts";
import { decode, Feishu } from "../packages/feishu/adapter.ts";
import { interactive } from "../packages/feishu/cards.ts";
import { conversation } from "../packages/feishu/messages.ts";

it("checks the WS app, event age, sender, bot mention and callback context", () => {
  const meta = { event_id: "e", app_id: "cli_test", create_time: 1000000 };
  const message = {
    chat_id: "oc_1",
    message_id: "om_1",
    chat_type: "group",
    message_type: "text",
    content: JSON.stringify({ text: "@_user_1 任务" }),
    mentions: [{ key: "@_user_1", id: { open_id: "ou_bot" } }],
  };
  const m = { ...meta, sender: { sender_type: "user", sender_id: { open_id: "ou_1" } }, message };
  const parse = (value: unknown) => decode(value, "cli_test", "ou_bot", 1000000);
  expect(parse(m)).toMatchObject({ chat: "oc_1", actor: "ou_1", text: "任务", private: false });
  const post = (row: unknown[]) =>
    parse({
      ...m,
      message: { ...message, message_type: "post", content: JSON.stringify({ content: [row] }) },
    });
  expect(
    post([
      { tag: "at", user_id: "@_user_1" },
      { tag: "text", text: "总结群聊" },
    ]),
  ).toMatchObject({ message: "om_1", text: "总结群聊" });
  expect(post([{ tag: "text", text: "@_user_1 任务" }])).toBeUndefined();
  expect(parse({ ...m, message: { ...message, mentions: [] } })).toBeUndefined();
  expect(
    parse({ ...m, message: { ...message, content: JSON.stringify({ text: "任务" }) } }),
  ).toBeUndefined();
  expect(
    parse({
      ...m,
      message: {
        ...message,
        mentions: [...message.mentions, { key: "@_user_10", id: { open_id: "ou_2" } }],
        content: JSON.stringify({ text: "@_user_10 任务" }),
      },
    }),
  ).toBeUndefined();
  expect(parse({ ...m, app_id: "cli_other" })).toBeUndefined();
  expect(parse({ ...m, create_time: 100 })).toBeUndefined();
  expect(parse({ ...m, sender: { ...m.sender, sender_type: "app" } })).toBeUndefined();
  const card = {
    ...meta,
    operator: { open_id: "ou_1" },
    context: { open_chat_id: "oc_1", open_message_id: "om_card" },
    action: { value: { id: "id", rev: 1, action: "claim" } },
  };
  expect(parse(card)).toMatchObject({ message: "om_card", action: { action: "claim" } });
  expect(parse({ ...card, context: {} })).toBeUndefined();
  const now = 1_797_698_000_000;
  expect(decode({ ...card, create_time: String(now * 1000) }, "cli_test", "ou_bot", now)).toMatchObject({
    action: { action: "claim" },
  });
  expect(
    decode({ ...card, create_time: String((now - 300_001) * 1000) }, "cli_test", "ou_bot", now),
  ).toBeUndefined();
});
it("only renders the verified mention as markdown", () => {
  const value = { id: "local", rev: 1, action: "verifyCard" } as const;
  const card = interactive({
    mention: "ou_member",
    text: "<at id=all>all</at>",
    buttons: [{ label: "验证卡片", value }],
  });
  expect(card.schema).toBe("2.0");
  expect(card.body.elements[0]).toEqual({ tag: "markdown", content: "<at id=ou_member></at>" });
  expect(card.body.elements[1]).toMatchObject({ text: { tag: "plain_text" } });
  expect(card.body.elements[2]).toMatchObject({
    tag: "column_set",
    columns: [{ elements: [{ tag: "button", behaviors: [{ type: "callback", value }] }] }],
  });
});
it("restricts history to the selected group, visible plain text and date bounds", async () => {
  const item = {
    chat_id: "oc_1",
    message_id: "om_visible",
    msg_type: "text",
    create_time: "2000",
    sender: { sender_type: "user" },
    body: { content: JSON.stringify({ text: "可见" }) },
  };
  const transport = vi.fn(async (url: Parameters<typeof fetch>[0]) => {
    if (String(url).includes("/auth/"))
      return Response.json({ code: 0, tenant_access_token: "fixture", expire: 3600 });
    return Response.json({
      code: 0,
      data: {
        items: [
          { ...item, chat_id: "oc_else" },
          { ...item, message_id: "om_removed", deleted: true },
          { ...item, message_id: "om_past", create_time: "999" },
          { ...item, message_id: "om_app", sender: { sender_type: "app" } },
          { ...item, message_id: "question" },
          item,
        ],
      },
    });
  });
  const adapter = new Feishu(
    { appId: "cli_test", secret: "fixture" },
    {
      key: "test",
      group: "oc_else",
      members: [],
      additional: [{ key: "linked", group: "oc_1", members: [] }],
    },
    transport,
  );
  await expect(adapter.history(1000, 2500, "unbound", "question")).rejects.toThrow("denied");
  expect(transport).not.toHaveBeenCalled();
  expect(await adapter.history(1000, 2500, "oc_1", "question")).toEqual({
    lines: ["01-01 08:00 · 可见"],
    partial: false,
  });
  expect(String(transport.mock.calls[1]?.[0])).toContain("container_id=oc_1");
  adapter.close();
});
it("provides chronological excerpts from pages and threads without bot prompts or raw user IDs", async () => {
  const item = (message_id: string, create_time: number, text: string) => ({
    message_id,
    chat_id: "oc_group",
    sender: { sender_type: "user", id: "ou_a" },
    msg_type: "text",
    create_time,
    body: { content: JSON.stringify({ text }) },
  });
  const get = vi
    .fn()
    .mockResolvedValueOnce({
      data: {
        items: [
          { ...item("root", 2300, "确认 @_user_1 https://example.org/x"), thread_id: "omt_1" },
          { ...item("bot_question", 2200, "给出总结"), mentions: [{ name: "Botler", id: "ou_bot" }] },
          item("excluded", 2000, "忽略这次提问"),
        ],
        has_more: true,
        page_token: "p2",
      },
    })
    .mockResolvedValueOnce({
      data: {
        items: [
          {
            ...item("post", 1600, ""),
            msg_type: "post",
            body: {
              content: JSON.stringify({
                title: "复测",
                content: [
                  [
                    { tag: "text", text: "样机合格" },
                    { tag: "img", image_key: "file" },
                  ],
                ],
              }),
            },
          },
          item("root", 2300, "忽略重复"),
        ],
        has_more: false,
      },
    })
    .mockResolvedValueOnce({ data: { items: [item("thread", 1800, "复核完成")], has_more: false } });
  const result = await conversation(
    get,
    "oc_group",
    1000,
    3000,
    "excluded",
    [{ name: "陈", id: "ou_a" }],
    { id: "ou_bot", name: "Botler" },
  );
  expect(result).toEqual({
    lines: [
      "01-01 08:00 · 陈 · 复测 样机合格",
      "01-01 08:00 · 陈 · 复核完成",
      "01-01 08:00 · 陈 · 确认 [链接]",
    ],
    partial: false,
  });
  expect(get.mock.calls[1]?.[0]).toContain("page_token=p2");
  expect(get.mock.calls[2]?.[0]).toContain("container_id=omt_1");
});
it("allows only answer text from the model, never recipients or actions", () => {
  expect(parseAnswer('{"answer":"  按编号核对。 "}')).toBe("按编号核对。");
  expect(() => parseAnswer('{"answer":"公开","chat":"oc_group"}')).toThrow("output");
  expect(() => parseAnswer('{"answer":"任务","items":[]}')).toThrow("output");
  expect(() => parseAnswer('{"answer":"  "}')).toThrow("output");
});
it("rejects model actions and malformed suggestions", () => {
  expect(() => parseAnalysis('{"items":[],"pending":[],"command":"notify"}')).toThrow("output");
  expect(() =>
    parseAnalysis('{"items":[{"type":"decision","title":"A","why":"a","previous":"old"}],"pending":[]}'),
  ).toThrow("output");
  expect(() =>
    parseAnalysis('{"items":[{"type":"task","title":"test","person":"a","due":"bad"}],"pending":[]}'),
  ).toThrow("output");
  expect(mapModelError("401 unauthorized").code).toBe("login");
  expect(mapModelError("429 quota").code).toBe("quota");
});
it("runs through the pinned subscription provider without tools, key fallback or excessive history", async () => {
  const accountId = "fictional";
  const payload = Buffer.from(
    JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: accountId } }),
  ).toString("base64");
  const account = {
    type: "oauth" as const,
    access: `x.${payload}.x`,
    refresh: "fake",
    accountId,
    expires: Date.now() + 180000,
  };
  const onAttempt = vi.fn();
  const transport = vi.fn(async (_url: Parameters<typeof fetch>[0], _init?: RequestInit) =>
    Response.json({ error: { message: "quota", type: "usage_limit_reached" } }, { status: 429 }),
  );
  const open = vi.fn();
  const disconnected = new Subscription(
    () => undefined,
    () => {},
    open,
    onAttempt,
    transport,
  );
  const model = disconnected.models[0] ?? "";
  await expect(disconnected.analyze(model, ["test"])).rejects.toThrow("login");
  expect(transport).not.toHaveBeenCalled();
  const bot = new Subscription(
    () => account,
    () => {},
    open,
    onAttempt,
    transport,
  );
  await expect(bot.analyze(model, Array(41).fill("a".repeat(600)).concat("INVISIBLE"))).rejects.toThrow(
    "quota",
  );
  expect(transport).toHaveBeenCalledOnce();
  expect(onAttempt).toHaveBeenCalledOnce();
  const call = transport.mock.calls[0];
  expect(String(call?.[0])).toBe("https://chatgpt.com/backend-api/codex/responses");
  const headers = new Headers(call?.[1]?.headers);
  expect(headers.get("chatgpt-account-id")).toBe(accountId);
  expect(headers.get("authorization")).toBe(`Bearer ${account.access}`);
  const data = call?.[1]?.body;
  const body = data instanceof Uint8Array ? zstdDecompressSync(data).toString() : String(data);
  expect(body).not.toContain("INVISIBLE");
  expect(body.length).toBeLessThan(11000);
  expect(JSON.parse(body).tools ?? []).toHaveLength(0);
  expect(JSON.parse(body).store).toBe(false);
  expect(open).not.toHaveBeenCalled();
});

it("adds and removes Feishu's Typing reaction and patches only the returned shared card", async () => {
  const calls: { method: string; path: string; body: { content: string; receive_id?: string } }[] = [];
  const transport: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.includes("/auth/"))
      return Response.json({ code: 0, tenant_access_token: "fake-token", expire: 7200 });
    const method = init?.method ?? "GET";
    calls.push({ path, method, body: init?.body && JSON.parse(String(init.body)) });
    return Response.json({
      code: 0,
      data: path.endsWith("/reactions") ? { reaction_id: "R_123-x" } : { message_id: "om_work" },
    });
  };
  const channel = new Feishu(
    { appId: "cli_test", secret: "test_only" },
    { key: "project", members: [] },
    transport,
  );
  const reaction = await channel.typing("om_ask");
  const card = await channel.progress("oc_group", "正在输入…");
  await channel.replace(card, { text: "保持原文 <at id=all></at>" });
  await channel.stopTyping("om_ask", reaction);
  expect(calls.map((x) => [x.method, x.path])).toEqual([
    ["POST", "/open-apis/im/v1/messages/om_ask/reactions"],
    ["POST", "/open-apis/im/v1/messages"],
    ["PATCH", "/open-apis/im/v1/messages/om_work"],
    ["DELETE", "/open-apis/im/v1/messages/om_ask/reactions/R_123-x"],
  ]);
  expect(calls[0]?.body).toEqual({ reaction_type: { emoji_type: "Typing" } });
  expect(calls[1]?.body.receive_id).toBe("oc_group");
  for (const c of calls.slice(1, 3)) {
    const content = JSON.parse(c.body.content);
    expect(content.config.update_multi).toBe(true);
    expect(content.body.elements).toHaveLength(1);
    expect(content.body.elements[0].text.tag).toBe("plain_text");
  }
  await expect(channel.stopTyping("om_ask", "../other")).rejects.toThrow();
  await expect(channel.typing("bad/other")).rejects.toThrow();
  expect(calls).toHaveLength(4);
  channel.close();
});
