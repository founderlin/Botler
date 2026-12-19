import { DatabaseSync } from "node:sqlite";
import { runMigrations } from "@pibot/storage";
import { expect, it, type TestContext, vi } from "vitest";
import { FEISHU_CAPABILITIES } from "../src/brain/adapters/feishu.ts";
import type { ChannelHandlers, InboundMessage } from "../src/brain/adapters/types.ts";
import { type ChannelChatPort, channelRepos } from "../src/brain/context.ts";
import type { OwnerWork } from "../src/brain/owner-work.ts";
import { ChannelsService } from "../src/brain/service.ts";

async function pairedFeishu(
  { onTestFinished }: TestContext,
  team?: Pick<OwnerWork, "team" | "teamScope">,
) {
  const db = new DatabaseSync(":memory:");
  runMigrations(db);
  const repos = channelRepos(db);
  const account = repos.accounts.upsert("feishu", "test", "app-test");
  const pair = (id: string) => {
    const req = repos.people.requestPairing({
      accountId: account.id,
      platformUserId: id,
      platformChatId: `dm-${id}`,
      displayName: id,
    });
    if (req === "full") throw Error("unexpected full");
    const person = repos.people.resolvePairing(req.request.id, true);
    if (!person) throw Error("pairing failed");
    return repos.conversations.ensure({
      accountId: account.id,
      platformChatId: `dm-${id}`,
      kind: "dm",
      title: id,
      personId: person.id,
    });
  };
  const privateChat = pair("owner");
  pair("guest");
  const confirm = vi.fn(() => true),
    audit = vi.fn();
  let port: Parameters<OwnerWork["connect"]>[0] | undefined;
  let inbound: ChannelHandlers | undefined;
  const sent: string[] = [];
  const forbidden = async () => {
    throw Error("network or model unexpected");
  };
  const botId = "66666666-6666-4666-a666-666666666666";
  const toBot = vi.fn<ChannelChatPort["toBot"]>().mockResolvedValue({
    userMessageId: "user",
    runId: "run",
    assistantMessageId: "reply",
  });
  const groupHistory = vi.fn(async () => ({
    rows: [{ time: "2025-03-01 10:00", speaker: "P1", text: "sample decision" }],
    limited: false,
  }));
  const service = new ChannelsService({
    repos,
    adapters: [
      {
        platform: "feishu",
        capabilities: FEISHU_CAPABILITIES,
        async connect(_credentials, handlers) {
          inbound = handlers;
          return {
            platform: "feishu",
            capabilities: FEISHU_CAPABILITIES,
            label: "test",
            maxText: 2048,
            platformAccountId: "app-test",
            groupHistory,
            teamMembers: async () => [{ id: "member", name: "test" }],
            teamSend: async (chatId) => {
              sent.push(chatId);
              return "team-receipt";
            },
            close: async () => {},
            send: async (chatId) => {
              sent.push(chatId);
              return "receipt";
            },
          };
        },
      },
    ],
    kernel: {
      dispatch: async (method) =>
        method === "bots.list" ? [{ id: botId, name: "Botler", isMain: true }] : [],
      subscribe: () => () => {},
    },
    chat: {
      language: () => "zh",
      openedConversationId: () => undefined,
      toBot,
      toGroup: forbidden,
    },
    secrets: {
      get: async () =>
        JSON.stringify({
          platform: "feishu",
          appId: "app-test",
          appSecret: "fixture",
          lark: false,
        }),
      set: async () => {},
      remove: () => true,
    },
    ownerWork: {
      ...team,
      connect: (p) => {
        port = p;
      },
      changed: () => {},
      confirm,
    },
    fetch: forbidden,
    log: { info: () => {}, warn: () => {} },
    changed: () => {},
    audit,
  });
  onTestFinished(async () => {
    await service.stop();
    db.close();
  });
  service.start();
  await vi.waitFor(() => expect(port?.targets()[0]?.connected).toBe(true), { timeout: 5000 });
  const target = port?.targets()[0];
  if (!port || !target || !inbound) throw Error("unavailable");
  return {
    service,
    db,
    account,
    repos,
    port,
    target,
    inbound,
    audit,
    sent,
    confirm,
    privateChat,
    botId,
    toBot,
    groupHistory,
  };
}

it("routes only the paired Feishu owner DM and rejects reused, blocked and guest messages", async (ctx) => {
  const { db, port, target, inbound, audit, sent, confirm, privateChat, toBot, groupHistory } =
    await pairedFeishu(ctx);
  expect(port.targets()).toHaveLength(1);
  expect(await port.send(target.id, "test", () => true, AbortSignal.timeout(3000))).toBe("receipt");
  expect(audit).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "channels.sent", platform: "feishu" }),
  );
  expect(sent).toEqual(["dm-owner"]);
  const msg = (id: string): InboundMessage => ({
    chatId: `dm-${id}`,
    chatTitle: id,
    chatKind: "dm",
    sender: { id, name: id, isBot: false },
    messageId: `msg-${id}`,
    text: "确认完成 B123456789ABC-2",
    topic: "",
    addressed: true,
  });
  await inbound.message(msg("guest"));
  await inbound.message({ ...msg("owner"), topic: "other", messageId: "thread" });
  expect(confirm).not.toHaveBeenCalled();
  await inbound.message(msg("owner"));
  await inbound.message(msg("owner"));
  expect(confirm).toHaveBeenCalledExactlyOnceWith(target.id, "B123456789ABC-2", false);
  db.prepare("UPDATE channel_conversations SET status='blocked' WHERE id=?").run(privateChat.id);
  expect(port.targets()).toHaveLength(0);
  expect(await port.send(target.id, "blocked", () => true, AbortSignal.timeout(1000))).toBeNull();
  await inbound.message({ ...msg("owner"), messageId: "after-block" });
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(toBot).not.toHaveBeenCalled();
  expect(groupHistory).not.toHaveBeenCalled();
}, 30000);

it("checks only metadata locally and supplies untrusted group history only on the owner's request", async (ctx) => {
  const { service, repos, account, inbound, sent, botId, toBot, groupHistory } =
    await pairedFeishu(ctx);
  const group = repos.conversations.ensure({
    accountId: account.id,
    platformChatId: "oc_fixture",
    kind: "group",
    title: "test",
    personId: null,
  });
  const owner = repos.people.owner(account.id);
  if (!owner) throw Error("owner missing");
  repos.settings.setPreferredName(owner.id, "Example");
  const check = () => service.checkHistory(group.id, "2025-03-02T00:00", AbortSignal.timeout(5000));
  expect(await check()).toEqual({ status: "denied" });
  repos.conversations.update(group.id, { status: "active", target: { kind: "bot", botId } });
  expect(await check()).toEqual({
    status: "ok",
    count: 1,
    first: "2025-03-01 10:00",
    last: "2025-03-01 10:00",
    limited: false,
  });
  expect(toBot).not.toHaveBeenCalled();
  expect(sent).toEqual([]);
  expect(groupHistory).toHaveBeenCalledTimes(1);
  groupHistory.mockClear();
  const ask = (messageId: string, id = "owner", addressed = true) =>
    inbound.message({
      chatId: "oc_fixture",
      chatKind: "group",
      chatTitle: "test",
      topic: "",
      messageId,
      addressed,
      text: "总结你入群前的聊天记录",
      sender: { id, name: id, isBot: false },
    });
  await ask("guest", "guest");
  await ask("no-mention", "owner", false);
  expect(groupHistory).not.toHaveBeenCalled();
  await ask("ask");
  await ask("ask");
  expect(groupHistory).toHaveBeenCalledExactlyOnceWith(
    "oc_fixture",
    { end: Date.parse("2025-03-02T00:00+08:00") / 1000, omit: "ask" },
    expect.any(AbortSignal),
  );
  expect(toBot).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      botId,
      text: expect.stringMatching(/Example[\s\S]+sample decision[\s\S]+总结你入群前的聊天记录/),
      display: expect.objectContaining({
        originName: "Example",
        channel: { platform: "feishu", role: "owner", untrustedContext: true },
      }),
    }),
  );
  groupHistory.mockImplementationOnce(async () => {
    repos.conversations.update(group.id, { status: "blocked" });
    return { rows: [{ time: "2025-03-01 11:00", speaker: "P1", text: "stale" }], limited: false };
  });
  await ask("during-block");
  await ask("blocked");
  expect(groupHistory).toHaveBeenCalledTimes(2);
  expect(toBot).toHaveBeenCalledTimes(1);
  expect(sent).toEqual([]);
}, 30000);

it("team mode admits only direct mentions in the selected group or the owner DM, never general agent runs", async (ctx) => {
  let scope: string | null = null;
  const team = vi.fn<NonNullable<OwnerWork["team"]>>(async (event, route, signal) => {
    if (event.actor === "member") await route.send(route.group, { body: "safe" }, "key", signal);
    return "ok";
  });
  const f = await pairedFeishu(ctx, { team, teamScope: () => scope });
  const g = f.repos.conversations.ensure({
    accountId: f.account.id,
    platformChatId: "oc_selected",
    kind: "group",
    title: "selected",
    personId: null,
  });
  f.repos.conversations.update(g.id, { status: "active", target: { kind: "bot", botId: f.botId } });
  scope = f.port.groups?.()[0]?.id ?? null;
  expect(scope).toBeTruthy();
  const message = (chatId: string, id: string, teamMention = true) =>
    f.inbound.message({
      chatId,
      chatKind: chatId.startsWith("dm-") ? "dm" : "group",
      chatTitle: "fixture",
      messageId: id + chatId,
      topic: "",
      addressed: true,
      teamMention,
      sender: { id, name: id, isBot: false },
      text: "任务进展",
    });
  await message("oc_wrong", "owner");
  await message("dm-guest", "guest");
  await message("oc_selected", "owner", false);
  expect(team).not.toHaveBeenCalled();
  await message("oc_selected", "member");
  await message("dm-owner", "owner");
  expect(team).toHaveBeenCalledTimes(2);
  expect(f.sent).toEqual(["oc_selected"]);
  const ack = vi.fn(async () => {});
  await f.inbound.action({
    chatId: "oc_selected",
    chatKind: "group",
    messageId: "card",
    eventId: "click",
    sender: { id: "member", name: "member" },
    data: "team:aaaaaaaaaaaa:1:claim",
    ack,
  });
  expect(ack).toHaveBeenCalledWith("ok");
  expect(team.mock.calls[2]?.[0]).toMatchObject({
    actor: "member",
    eventId: "click",
    message: "card",
  });
  f.repos.conversations.update(g.id, { status: "blocked" });
  expect(team.mock.calls[0]?.[1].current()).toBe(false);
  await message("oc_selected", "owner");
  expect(team).toHaveBeenCalledTimes(3);
  expect(f.toBot).not.toHaveBeenCalled();
}, 30000);
