import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { EventDispatcher } from "@larksuiteoapi/node-sdk";
import { afterEach, expect, it, vi } from "vitest";
import { Controller } from "../apps/desktop/controller.ts";
import { DesktopFiles } from "../apps/desktop/files.ts";
import { Store, uid } from "../packages/core/store.ts";
import { permissionJson, readiness } from "../packages/feishu/setup.ts";
import type { Request } from "../packages/protocol/index.ts";

const mock = vi.hoisted(() => ({
  clipboard: "fake-secret",
  dispatch: undefined as EventDispatcher | undefined,
  openExternal: vi.fn(),
  showItemInFolder: vi.fn(),
  close: vi.fn(),
  decrypt: vi.fn((value: Buffer) => value.toString()),
}));

vi.mock("../apps/desktop/local-login.ts", () => ({
  localLogin: () => {
    const accountId = "test-owner";
    const payload = Buffer.from(
      JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: accountId } }),
    ).toString("base64url");
    return {
      type: "oauth",
      accountId,
      access: `fake.${payload}.token`,
      expires: Date.now() + 900000,
      refresh: "",
    };
  },
}));
function modelReply(answer?: string) {
  const text = JSON.stringify(
    answer
      ? { answer }
      : {
          items: [{ type: "task", person: "林", title: "确认样机" }],
          pending: [],
        },
  );
  const item = {
    type: "message",
    id: "msg_1",
    role: "assistant",
    content: [{ type: "output_text", text }],
  };
  const events = [
    { type: "response.created", response: { id: "resp_1" } },
    { type: "response.output_item.done", output_index: 0, item },
    {
      type: "response.completed",
      response: {
        id: "resp_1",
        status: "completed",
        output: [item],
        usage: { input_tokens: 123, output_tokens: 42, total_tokens: 165 },
      },
    },
  ];
  return new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });
}
vi.mock("electron", () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => "test",
    encryptString: (value: string) => Buffer.from(value),
    decryptString: mock.decrypt,
  },
  clipboard: {
    readText: () => mock.clipboard,
    writeText: (value: string) => {
      mock.clipboard = value;
    },
  },
  shell: { openExternal: mock.openExternal, showItemInFolder: mock.showItemInFolder },
}));
vi.mock("@larksuiteoapi/node-sdk", async (importOriginal) => {
  const { EventDispatcher } = await importOriginal<typeof import("@larksuiteoapi/node-sdk")>();
  return {
    EventDispatcher,
    WSClient: class {
      constructor(private opts: { onReady: () => void }) {}
      async start({ eventDispatcher }: { eventDispatcher: EventDispatcher }) {
        mock.dispatch = eventDispatcher;
        this.opts.onReady();
      }
      close = mock.close;
    },
  };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("defers old OAuth access until Settings and does not repeat a refused request on refresh", async () => {
  const db = new Store(":memory:");
  db.put(
    "oauth",
    Buffer.from(
      JSON.stringify({
        type: "oauth",
        accountId: "test-owner",
        access: "fake-token",
        refresh: "unused",
        expires: Date.now() + 600000,
      }),
    ).toString("base64"),
  );
  const main = new Controller(db, "zh", "v0.2.0", () => {}, "signed-build");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    main.start();
    const read = () => main.run({ op: "read" });
    expect(await read()).toMatchObject({ ok: true, value: { keychain: "pending" } });
    expect(mock.decrypt).not.toHaveBeenCalled();
    mock.decrypt.mockImplementationOnce(() => {
      throw Error("refused");
    });
    expect(await main.run({ op: "authorizeKeychain" })).toEqual({ ok: false, code: "secure" });
    expect(await read()).toMatchObject({ ok: true, value: { keychain: "pending" } });
    expect(mock.decrypt).toHaveBeenCalledOnce();
    expect(await main.run({ op: "authorizeKeychain" })).toMatchObject({
      ok: true,
      value: { account: expect.stringContaining("ChatGPT"), keychain: "automatic" },
    });
    expect(await main.run({ op: "authorizeKeychain" })).toEqual({ ok: false, code: "stale" });
  } finally {
    main.close();
  }
});

it("reveals a saved video only from the selected project and rejects stale desktop actions", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bolter-project-files-"));
  const db = new Store(":memory:");
  db.put("scope", {
    key: "first",
    group: "oc_first",
    owner: "ou_owner",
    members: [],
    additional: [{ key: "second", group: "oc_second", members: [] }],
  });
  const main = new Controller(db, "zh", "v0.2.0", () => {}, undefined, dir);
  const id = "a".repeat(64);
  const action = { op: "openFile", key: "second", id };
  try {
    await new DesktopFiles(db, dir).save(
      "second",
      {
        message: "om_video",
        fingerprint: id,
        title: "现场视频",
        at: 1234,
        resource: { kind: "video", key: "file_video", nativeImage: false },
      },
      async () => new Response("sample").body as ReadableStream<Uint8Array>,
    );
    expect(await main.run({ op: "read" })).toMatchObject({ value: { files: { items: [] } } });
    const selected = await main.run({ op: "selectProject", key: "second" });
    expect(selected).toMatchObject({
      value: { files: { items: [{ id, title: "现场视频" }], page: 1 } },
    });
    expect(JSON.stringify(selected)).not.toContain(dir);
    expect(await main.run(action)).toMatchObject({ ok: true });
    expect(mock.showItemInFolder).toHaveBeenCalledExactlyOnceWith(
      join(dir, "Files", "second", "aaaaaaaaaaaa-video.mp4"),
    );
    await main.run({ op: "selectProject", key: "first" });
    expect(await main.run(action)).toEqual({ ok: false, code: "stale" });
    expect(await main.run({ ...action, key: "first" })).toEqual({ ok: false, code: "missing" });
    expect(mock.showItemInFolder).toHaveBeenCalledOnce();
    expect(mock.openExternal).not.toHaveBeenCalled();
  } finally {
    main.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("keeps history out of basic app permissions", () => {
  const minimal = JSON.parse(permissionJson(false)).scopes;
  const optional = JSON.parse(permissionJson(true)).scopes;
  expect(minimal.user).toEqual([]);
  expect(minimal.tenant).toHaveLength(6);
  expect(minimal.tenant).toContain("im:message.reactions:write_only");
  expect(minimal.tenant).toContain("im:message:send_as_bot");
  expect(optional.tenant).toEqual([...minimal.tenant, "im:message:readonly", "im:message.group_msg"]);
});
it("pairs via the SDK dispatcher, tests the callback, rotates credentials and reopens the same SQLite project", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bolter-pair-"));
  const create = (profile = "first-signer") =>
    new Controller(new Store(join(dir, "test.sqlite")), "zh", "v0.2.0", () => {}, profile);
  const appId = "cli_123456";
  let bot = "ou_robot",
    name = "样机项目",
    modelAnswer: string | undefined,
    denied = "",
    validSecret = "fake-secret";
  const sent: { receive_id: string; content: string }[] = [];
  const logger = vi.spyOn(console, "warn").mockImplementation(() => {});
  const transport = vi.fn(async (url: string, init: RequestInit) => {
    if (String(url) === "https://chatgpt.com/backend-api/codex/responses")
      return modelReply(modelAnswer);
    const path = new URL(url).pathname;
    const ok = (data: unknown) => Response.json({ code: 0, data });
    const reject = () => Response.json({ code: 99991672, msg: "failed fake-secret" }, { status: 403 });
    const body = JSON.parse(String(init.body ?? "{}"));
    if (path.endsWith("/auth/v3/tenant_access_token/internal"))
      return body.app_id === appId && body.app_secret === validSecret
        ? Response.json({ code: 0, tenant_access_token: "fake-token", expire: 7200 })
        : reject();
    if (denied && path.endsWith(denied)) return reject();
    if (path.endsWith("/bot/v3/info"))
      return Response.json({ code: 0, bot: { open_id: bot, app_name: "试运行" } });
    if (path.endsWith("/im/v1/chats/oc_group")) return ok({ name });
    if (path.endsWith("/im/v1/chats/oc_second")) return ok({ name: "另一群" });
    if (path.endsWith("/reactions") && init.method === "POST") return ok({ reaction_id: "typing_1" });
    if (path.endsWith("/reactions/typing_1") && init.method === "DELETE") return ok({});
    if (
      path.endsWith("/im/v1/chats/oc_group/members") ||
      path.endsWith("/im/v1/chats/oc_second/members")
    )
      return ok({ has_more: false, items: [{ member_id: "ou_owner", name: "林" }] });
    if (path.endsWith("/im/v1/messages") && init.method === "POST") {
      sent.push(body);
      return ok({ message_id: `om_${sent.length}` });
    }
    if (path.endsWith("/im/v1/messages") && init.method === "GET") {
      const chat_id = new URL(url).searchParams.get("container_id");
      return ok({
        has_more: false,
        items: [
          {
            chat_id,
            message_id: "om_history",
            msg_type: "text",
            sender: { sender_type: "user", id: "ou_owner" },
            create_time: Date.now() - 10000,
            body: { content: JSON.stringify({ text: "样机已通过复测" }) },
          },
        ],
      });
    }
    throw Error("Unexpected request");
  });
  vi.stubGlobal("fetch", transport);
  let main = create();
  async function run(req: Request) {
    const res = await main.run(req);
    if (!res.ok) throw Error(res.code);
    expect(JSON.stringify(res)).not.toMatch(/fake-secret|fake-token|next-secret/);
    return res.value;
  }
  async function event(event_type: string, event: unknown) {
    if (!mock.dispatch) throw Error("WS missing");
    await mock.dispatch.invoke(
      {
        schema: "2.0",
        header: {
          event_type,
          app_id: appId,
          event_id: uid(),
          create_time: String(Date.now() * (event_type === "card.action.trigger" ? 1000 : 1)),
        },
        event,
      },
      { needCheck: false },
    );
    // Drain the controller's serial queue before reading its state.
    const { model } = await run({ op: "read" });
    return run({ op: "model", name: model });
  }
  const message = (text: string, group = false, chat = "oc_group") =>
    event("im.message.receive_v1", {
      sender: { sender_type: "user", sender_id: { open_id: "ou_owner" } },
      message: {
        chat_id: group ? chat : "oc_dm",
        chat_type: group ? "group" : "p2p",
        message_id: uid(),
        message_type: "text",
        content: JSON.stringify({ text }),
        mentions:
          group || text.includes("@_user_1") ? [{ key: "@_user_1", id: { open_id: "ou_robot" } }] : [],
      },
    });
  const status = ({ connection, project }: Awaited<ReturnType<typeof run>>) =>
    readiness(connection, project);
  try {
    const connect = { op: "connect", appId } as const;
    mock.clipboard = "invalid-fixture";
    await expect(run(connect)).rejects.toThrow("credentials");
    expect((await run({ op: "read" })).demo).toBe(true);
    mock.clipboard = validSecret;
    const first = await run(connect);
    expect(first.project.bot).toEqual({ id: "ou_robot", name: "试运行" });
    expect(status(first)).toBe("awaitOwner");
    await run({ op: "setup", action: "binding" });
    expect(mock.clipboard).toBe(`绑定 ${first.pin}`);
    expect(status(await message(mock.clipboard))).toBe("awaitGroup");
    expect(sent).toHaveLength(1);
    const value = JSON.parse(sent[0]?.content ?? "{}").body.elements[1].columns[0].elements[0]
      .behaviors[0].value;
    const linked = await message("@_user_1 设为项目群", true);
    expect(status(linked)).toBe("awaitCallback");
    expect(linked.project.name).toBe(name);
    expect(
      status(
        await event("card.action.trigger", {
          operator: { open_id: "ou_owner" },
          context: { open_chat_id: "oc_dm", open_message_id: "om_1" },
          action: { value },
        }),
      ),
    ).toBe("connected");
    expect(sent.map((x) => x.receive_id)).toEqual(["oc_dm", "oc_group", "oc_dm"]);
    for (const [suffix, code] of [
      ["/bot/v3/info", "bot"],
      ["/chats/oc_group", "groupInfo"],
      ["/members", "members"],
    ] as const) {
      denied = suffix;
      await expect(run({ op: "sync" })).rejects.toThrow(code);
    }
    denied = "";
    name = "测试群";
    const updated = await run({ op: "sync" });
    expect(updated.checkedAt).toBeGreaterThan(0);
    expect(updated.project.name).toBe(name);
    expect(updated.used).toBe(0);
    expect(sent).toHaveLength(3);
    await run({ op: "localLogin" });
    const preview = await message("试验结束，由林确认样机。");
    expect(preview.used).toBe(1);
    expect(preview.entries).toHaveLength(0);
    expect(sent[3]?.receive_id).toBe("oc_dm");
    expect(sent[3]?.content).toContain("确认样机");
    const save = JSON.parse(sent[3]?.content ?? "{}").body.elements[1].columns[0].elements[0]
      .behaviors[0].value;
    expect(save.action).toBe("save");
    const saved = await event("card.action.trigger", {
      operator: { open_id: "ou_owner" },
      context: { open_chat_id: "oc_dm", open_message_id: "om_4" },
      action: { value: save },
    });
    expect(saved.entries[0]).toMatchObject({ title: "确认样机", shared: false });
    expect(sent).toHaveLength(5);
    expect(sent.slice(2).every((s) => s.receive_id === "oc_dm")).toBe(true);
    mock.clipboard = "next-secret";
    await expect(run({ op: "rotateSecret" })).rejects.toThrow("credentials");
    expect(mock.close).not.toHaveBeenCalled();
    validSecret = mock.clipboard;
    bot = "ou_another";
    await expect(run({ op: "rotateSecret" })).rejects.toThrow("credentials");
    expect(mock.close).not.toHaveBeenCalled();
    bot = "ou_robot";
    await run({ op: "rotateSecret" });
    expect(mock.close).toHaveBeenCalledOnce();
    main.close();
    main = create();
    main.start();
    const connected = await run({ op: "sync" });
    expect(connected.keychain).toBe("automatic");
    expect(status(connected)).toBe("connected");
    expect(connected.project.key).toBe(first.project.key);
    expect(connected.entries[0]).toMatchObject({ title: "确认样机", delivery: "none" });
    expect(sent).toHaveLength(5);
    const row = connected.entries[0];
    if (!row) throw Error("missing task");
    denied = "/messages";
    await expect(
      run({ op: "act", button: { id: row.id, rev: row.rev, action: "notify" } }),
    ).rejects.toThrow("deliveryPermission");
    expect((await run({ op: "read" })).entries[0]).toMatchObject({ delivery: "failed" });
    denied = "";
    const failed = (await run({ op: "read" })).entries[0];
    if (!failed) throw Error("missing failed task");
    await run({ op: "act", button: { id: failed.id, rev: failed.rev, action: "notify" } });
    expect(
      sent.filter((s) => s.receive_id === "oc_group" && s.content.includes("<at id=")),
    ).toHaveLength(1);
    expect(sent.at(-1)?.content).not.toContain(failed.source);
    expect(sent.at(-1)?.content).toContain("<at id=ou_owner>");
    expect(JSON.stringify(logger.mock.calls)).not.toMatch(/fake-secret|fake-token|next-secret/);
    const multi = await message("@_user_1 设为项目群", true, "oc_second");
    expect(multi.projects).toHaveLength(2);
    expect(sent.at(-1)?.receive_id).toBe("oc_second");
    expect(multi.project.key).toBe(first.project.key);
    const other = multi.projects[1];
    if (!other) throw Error("project missing");
    const selected = await run({ op: "selectProject", key: other.key });
    expect(selected.entries).toHaveLength(0);
    expect(selected.project.group).toBe("oc_second");
    await expect(
      run({
        op: "save",
        group: "oc_group",
        notify: true,
        proposal: { type: "task", person: "林", title: "过期操作" },
      }),
    ).rejects.toThrow("stale");
    await message("切换项目群 2");
    main.close();
    // Upgrade a project already at the saved daily cap.
    const legacy = new Store(join(dir, "test.sqlite"));
    legacy.put("limit", 10);
    for (let i = legacy.usage(); i < 10; i++) legacy.audit("inference");
    legacy.close();
    main = create("updated-signer");
    mock.decrypt.mockClear();
    main.start();
    const pending = await run({ op: "read" });
    expect(pending.keychain).toBe("pending");
    expect(pending.connection).toBe("offline");
    expect(pending.account).toContain("ChatGPT");
    await expect(run({ op: "sync" })).rejects.toThrow("secure");
    expect(mock.decrypt).not.toHaveBeenCalled();
    const restored = await run({ op: "authorizeKeychain" });
    expect(mock.decrypt).toHaveBeenCalledOnce();
    expect(restored.keychain).toBe("automatic");
    expect(restored.connection).toBe("connected");
    expect(restored.used).toBe(10);
    expect(restored).not.toHaveProperty("limit");
    const desktop = await run({ op: "analyze", text: "由林确认样机。" });
    expect(desktop.used).toBe(11);
    expect(desktop.analysis?.items[0]?.title).toBe("确认样机");
    expect(restored.project.name).toBe("另一群");
    expect(restored.projects).toHaveLength(2);
    await message("项目群");
    expect(sent.at(-1)?.content).toContain("另一群（当前）");
    const original = await run({ op: "selectProject", key: first.project.key });
    expect(original.entries[0]?.id).toBe(row.id);
    modelAnswer = "按任务编号核对。";
    const count = sent.length;
    await message("@_user_1 请问，如何核对回执？", true);
    await message("@_user_1 请问，如何核对回执？");
    await message("@_user_1 请在群里回答：如何核对回执？");
    await message("@_user_1 如何核对回执？");
    const answers = sent.slice(count);
    expect(answers.map((s) => s.receive_id)).toEqual(["oc_group", "oc_dm", "oc_second", "oc_dm"]);
    for (const { content } of answers) {
      expect(content).toContain(modelAnswer);
      expect(content).not.toMatch(/callback|<at id/);
    }
    await message("@_user_1 在「测试群」回答：任务");
    expect(sent.at(-1)?.receive_id).toBe("oc_group");
    expect(sent.at(-1)?.content).toContain("确认样机");
    modelAnswer = "样机复测已通过。";
    const recapStart = sent.length;
    await message("@_user_1 对历史对话内容进行总结", true);
    await message("对历史对话内容进行总结");
    expect(sent.slice(recapStart).map((x) => x.receive_id)).toEqual(["oc_group", "oc_dm"]);
    for (const reply of sent.slice(recapStart)) {
      expect(reply.content).toContain(modelAnswer);
      expect(reply.content).toContain("过去3天 · 1 条可见群聊文字");
      expect(reply.content).not.toContain("callback");
    }
    expect((await run({ op: "read" })).used).toBe(17);
    const inspection = new DatabaseSync(join(dir, "test.sqlite"), { readOnly: true });
    try {
      const row = inspection
        .prepare("SELECT ref FROM audit WHERE kind='answered' ORDER BY rowid DESC LIMIT 1")
        .get();
      const receipt = JSON.parse(String(row?.ref));
      expect(receipt).toMatchObject({ totalTokens: 165, outputTokens: 42 });
      expect(JSON.stringify(receipt)).not.toMatch(/总结|样机|resp_1|token|ou_owner/);
    } finally {
      inspection.close();
    }
    expect((await run({ op: "unlink" })).demo).toBe(true);
    expect(mock.openExternal).not.toHaveBeenCalled();
  } finally {
    main.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
