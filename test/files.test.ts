import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DesktopFiles } from "../apps/desktop/files.ts";
import { Store } from "../packages/core/store.ts";
import { Feishu } from "../packages/feishu/adapter.ts";
import { interactive } from "../packages/feishu/cards.ts";
import { fillTitles } from "../packages/feishu/document-titles.ts";
import { type FileSearch, fileRequest } from "../packages/feishu/file-request.ts";
import { findFiles, original, safeLink } from "../packages/feishu/files.ts";
import { Problem } from "../packages/protocol/index.ts";

const now = Date.parse("2026-10-20T04:00:00Z");
const group = "oc_project";
function query(text: string): FileSearch {
  const q = fileRequest(text, now);
  if (!q || "hint" in q) throw Error("expected file search");
  return q;
}
function msg(type: string, content: unknown, overrides: Record<string, unknown> = {}) {
  return {
    chat_id: group,
    message_id: `om_${type}`,
    msg_type: type,
    sender: { sender_type: "user", id: "ou_lin" },
    body: { content: JSON.stringify(content) },
    create_time: String(now - 60000),
    message_position: "23",
    ...overrides,
  };
}
const file = msg("file", { file_name: "../../验收清单.pdf", file_key: "file_1" });
const image = msg("image", { image_key: "img_1" });
const video = msg("media", { file_key: "file_2", image_key: "cover", file_name: "test.mp4" });
const docUrl = "https://team.feishu.cn/docx/abc123?from=chat";
const post = msg("post", {
  title: "验收现场",
  content: [
    [
      { tag: "text", text: "姿态校准" },
      { tag: "a", href: docUrl, text: "验收方案" },
      { tag: "media", file_key: "file_3", image_key: "cover" },
      { tag: "img", image_key: "img_2" },
    ],
  ],
});
async function hit(text: string, items: unknown[]) {
  const result = await findFiles(async () => ({ data: { items } }), group, query(text), "om_exclude");
  const h = result.hits[0];
  if (!h) throw Error("no hit");
  return h;
}
describe("project resource search", () => {
  it.each([
    ["最近的视频在哪儿？", "video", ""],
    ["找11月3日的云文档", "cloud", ""],
    ["找上个月的图片", "image", ""],
    ["找文件 9月1日 样品", "file", "样品"],
    ["聊天记录里面的视频在哪儿？", "video", ""],
    ["把群里最近一篇文档发我私聊", "document", ""],
    ["找文件 Plan验收规范", "file", "Plan验收规范"],
    ["找云文档 技术规格", "cloud", "技术规格"],
    ["帮我找一下昨天群里发的截图", "image", ""],
    ["找消息 研发", "message", "研发"],
    ["找链接 docs.example.org", "link", "docs.example.org"],
    ["给我历史记录的连接", "message", ""],
  ])("recognizes %s", (text, kind, keyword) => {
    expect(query(text)).toMatchObject({ kind, keyword });
  });
  it("keeps questions, assignments and opt-outs out of resource search", () => {
    for (const q of [
      "总结一下群聊",
      "帮我分析这份文档",
      "派给 陈 找视频",
      "不要找视频",
      "文件权限如何管理？",
      "检查连接",
      "最近有哪些人参与过讨论？",
    ])
      expect(fileRequest(q)).toBeUndefined();
    expect(query("找过去60天的图片").from).toBe(now - 60 * 86400000);
  });
  it("scans visible attachments, never treats a video cover as an image and ignores bot requests", async () => {
    const items = [
      video,
      msg("file", { file_name: "latest.mov", file_key: "file_4" }, { create_time: now - 100 }),
      msg(
        "media",
        { file_key: "other" },
        { chat_id: "other", message_id: "badgroup", create_time: now - 5 },
      ),
      msg(
        "media",
        { file_key: "other" },
        { deleted: true, message_id: "deleted", create_time: now - 5 },
      ),
      msg(
        "media",
        { file_key: "other" },
        { message_id: "robot", sender: { sender_type: "app" }, create_time: now - 5 },
      ),
      msg("media", { file_key: "other" }, { message_id: "om_exclude", create_time: now - 5 }),
    ];
    const result = await findFiles(
      async () => ({ data: { items } }),
      group,
      query("最近的视频在哪儿？"),
      "om_exclude",
    );
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0]).toMatchObject({
      title: "latest.mov",
      source: "https://applink.feishu.cn/client/chat/open?openChatId=oc_project&position=23",
    });
    const pics = await findFiles(
      async () => ({ data: { items: [...items, image] } }),
      group,
      query("找图片"),
      "om_exclude",
    );
    expect(pics.hits.map((h) => h.title)).toEqual(["图片"]);
    const asked = msg(
      "text",
      { text: "@_user_1 找链接 https://test.example.org" },
      { mentions: [{ id: "ou_bot" }] },
    );
    expect(
      (
        await findFiles(async () => ({ data: { items: [asked] } }), group, query("找链接"), "", {
          id: "ou_bot",
          name: "B",
        })
      ).hits,
    ).toEqual([]);
  });
  it("indexes captions, native inline video and image keys, and cloud document text", async () => {
    expect((await hit("找视频 校准", [post])).resource).toMatchObject({ key: "file_3", kind: "video" });
    expect((await hit("找图片 验收", [post])).resource).toMatchObject({ key: "img_2", kind: "image" });
    expect((await hit("找文档 验收方案", [post])).resource).toEqual({ kind: "document", url: docUrl });
    expect((await hit("找文件 清单", [file])).resource).toMatchObject({ kind: "file", key: "file_1" });
    expect(
      (await hit("找链接 example.org", [msg("text", { text: "参考 https://example.org/a，链接" })]))
        .resource,
    ).toEqual({ kind: "link", url: "https://example.org/a" });
    expect((await hit("找消息 定价", [msg("text", { text: "讨论定价" })])).resource.kind).toBe(
      "message",
    );
  });
  it("orders thread replies, builds position links and degrades without inventing positions", async () => {
    const thread = {
      ...video,
      message_id: "om_thread",
      thread_id: "omt_1",
      thread_message_position: "0",
      create_time: String(now - 10),
    };
    const result = await findFiles(
      async (path) => ({
        data: {
          items: path.includes("container_id_type=thread")
            ? [thread]
            : [{ ...video, thread_id: "omt_1" }],
        },
      }),
      group,
      query("最近的视频在哪儿？"),
      "",
    );
    expect(result.hits[0]?.source).toContain("thread_position=0");
    expect(safeLink.safeParse(result.hits[0]?.source).success).toBe(true);
    expect(
      (
        await hit("找视频", [
          {
            ...video,
            message_position: undefined,
            message_app_link:
              "https://applink.feishu.cn/client/chat/open?openChatId=oc_wrong&position=51",
          },
        ])
      ).source,
    ).toBeUndefined();
    const url = "https://applink.feishu.cn/client/message/link/open?token=abc";
    expect((await hit("找视频", [{ ...video, message_app_link: url }])).source).toBe(url);
  });
  it("keeps free-form URLs and commands out of navigable buttons", () => {
    for (const url of [
      "javascript:alert(1)",
      "file:///tmp/path",
      "https://example.org/",
      "https://example.feishu.cn.evil.org/docx/x",
      "https://example.feishu.cn/redirect",
      "https://user@x.feishu.cn/docx/test",
      "https://applink.feishu.cn/client/chat/open?openChatId=oc_project",
    ]) {
      expect(safeLink.safeParse(url).success).toBe(false);
      expect(() => interactive({ text: "link", links: [{ label: "open", url }] })).toThrow();
    }
    expect(
      JSON.stringify(interactive({ text: "doc", links: [{ label: "open", url: docUrl }] })),
    ).toContain('"type":"open_url"');
  });
  it("requires the same original, including all parts of the message", async () => {
    const h = await hit("找图片", [post]);
    for (const row of [
      { ...post, deleted: true },
      { ...post, chat_id: "other" },
      { ...post, body: { content: post.body.content.replace("验收", "修改") } },
    ]) {
      expect(() => original({ data: { items: [row] } }, group, h)).toThrow("sourceUnavailable");
    }
    expect(original({ data: { items: [post] } }, group, h)).toEqual(h);
  });
});
const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const close of cleanup.splice(0)) close();
});
function desktop() {
  const db = new Store(":memory:");
  const dir = mkdtempSync(join(tmpdir(), "bolter-files-"));
  cleanup.push(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { shelf: new DesktopFiles(db, dir), dir };
}
it("stores selected files privately with safe filenames and per-project bookmarks", async () => {
  const { shelf, dir } = desktop();
  const h = await hit("找文件", [file]);
  const load = vi.fn(async () => new Response("file content").body as ReadableStream<Uint8Array>);
  await shelf.save("scope1", h, load);
  await shelf.save("scope1", h, load);
  expect(load).toHaveBeenCalledTimes(1);
  const { path } = await shelf.resolve("scope1", h.fingerprint);
  expect(path).toMatch(new RegExp(`^${join(dir, "Files", "scope1")}/[^/]+[.]pdf$`));
  expect(readFileSync(path ?? "", "utf8")).toBe("file content");
  if (process.platform !== "win32") expect(statSync(path ?? "").mode & 0o777).toBe(0o600);
  const doc = await hit("找文档", [post]);
  await shelf.save("scope1", doc, load);
  expect(load).toHaveBeenCalledTimes(1);
  expect(await shelf.resolve("scope1", doc.fingerprint)).toEqual({ url: docUrl });
  expect(shelf.list("scope1", 1).items).toHaveLength(2);
  expect(JSON.stringify(shelf.list("scope1", 1))).not.toContain(docUrl);
  expect(shelf.list("scope2", 1).items).toHaveLength(0);
  await expect(shelf.resolve("scope2", h.fingerprint)).rejects.toThrow("missing");
});
it("cleans interrupted downloads and rejects symlinked folders", async () => {
  const { shelf, dir } = desktop();
  const h = await hit("找图片", [image]);
  await expect(
    shelf.save("scope1", h, async () => {
      throw new Problem("timeout");
    }),
  ).rejects.toThrow("timeout");
  expect(readdirSync(join(dir, "Files", "scope1"))).toHaveLength(0);
  expect(shelf.list("scope1", 1).items).toEqual([]);
  if (process.platform !== "win32") {
    symlinkSync(dir, join(dir, "Files", "scope2"));
    await expect(shelf.save("scope2", h, async () => new ReadableStream())).rejects.toThrow(
      "saveFailed",
    );
  }
});
it("uses the bound owner's open_id, Feishu-native forwarding and the correct resource types", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const adapter = new Feishu(
    { appId: "cli_test", secret: "test-secret" },
    { key: "s", members: [], group, owner: "ou_self", dm: "dm" },
    async (input, init) => {
      const url = String(input);
      if (url.includes("/auth/"))
        return Response.json({ code: 0, tenant_access_token: "local-test", expire: 3600 });
      calls.push({ url, init });
      if (url.includes("/resources/")) return new Response("bytes");
      if (url.includes("/forward?")) return Response.json({ code: 0, data: { message_id: "om_done" } });
      return Response.json({ code: 0, data: { items: [video] } });
    },
  );
  const h = await hit("找视频", [video]);
  expect(await adapter.originalFile(group, h)).toEqual(h);
  await expect(adapter.forwardFile(group, h.message, "ou_other", "id")).rejects.toThrow("denied");
  await expect(adapter.forwardFile("other", h.message, "ou_self", "id")).rejects.toThrow("denied");
  await adapter.forwardFile(group, h.message, "ou_self", "retry");
  expect(calls[1]?.url).toContain("/om_media/forward?receive_id_type=open_id&uuid=retry");
  expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({ receive_id: "ou_self" });
  await adapter.downloadFile(group, h);
  await adapter.downloadFile(group, await hit("找图片", [image]));
  expect(calls[2]?.url).toContain("/om_media/resources/file_2?type=file");
  expect(calls[3]?.url).toContain("/om_image/resources/img_1?type=image");
  expect(calls[3]?.init?.redirect).toBe("error");
  adapter.close();
});
it("uses adjacent descriptions as hints, never across people, threads or long gaps", async () => {
  const html = msg("file", { file_name: "cost-comparison.html", file_key: "file_html" });
  const caption = msg("text", { text: "付费方案 大家看一下" }, { create_time: now - 50000 });
  expect((await hit("把群里最近的一篇文档给我", [html, caption])).title).toBe("cost-comparison.html");
  expect(await hit("找文件 付费方案", [html, caption])).toMatchObject({
    title: "cost-comparison.html",
    adjacent: true,
  });
  for (const extra of [
    { sender: { sender_type: "user", id: "ou_b" } },
    { thread_id: "omt_other" },
    { create_time: now - 360000 },
  ]) {
    expect((await hit("找文件 付费方案", [html, { ...caption, ...extra }])).resource.kind).toBe(
      "message",
    );
  }
  const cloud = await hit("找云文档", [post, html]);
  expect(cloud.resource.kind).toBe("document");
});
it("understands TODO tables and matches hosted video links without fetching them", async () => {
  const table = msg("post", {
    content: [[{ tag: "a", href: "https://team.feishu.cn/sheets/s123", text: "待办清单" }]],
  });
  expect((await hit("上次的todo表格在哪儿？", [table])).title).toBe("待办清单");
  const v = msg("text", { text: "演示 https://example.com/motion.mp4" });
  expect((await hit("最近发布的视频在哪？", [v])).resource.kind).toBe("link");
});

it("searches the group's older visible history unless the owner specified a window", async () => {
  const oldDoc = msg("text", { text: docUrl }, { create_time: now - 47 * 86400000 });
  const get = vi.fn(async () => ({ data: { items: [oldDoc] } }));
  const result = await findFiles(get, group, query("最近的云文档在哪儿？"), "");
  expect(result.hits[0]?.resource).toEqual({ kind: "document", url: docUrl });
  expect(get).toHaveBeenCalledWith(expect.not.stringContaining("start_time"));
  expect((await findFiles(get, group, query("查最近30天的云文档"), "")).hits).toHaveLength(0);
  expect((await findFiles(get, group, query("查上个月的云文档"), "")).hits).toHaveLength(1);
});
it("matches a table described as a checklist even if it is a Markdown file", async () => {
  const list = msg("file", { file_key: "file_list", file_name: "验收待办清单.md" });
  const text = msg("text", { text: "todo" }, { create_time: now - 5000 });
  const result = await hit("上次的todo表格在哪儿？", [text, list]);
  expect(result.title).toBe("验收待办清单.md");
  expect(result.resource).toMatchObject({ kind: "file", key: "file_list" });
});
it("keeps calendar windows on Shanghai day and month boundaries", () => {
  expect(query("查2026-09-03的文档")).toMatchObject({
    from: Date.parse("2026-09-03T00:00:00+08:00"),
    to: Date.parse("2026-09-04T00:00:00+08:00"),
    keyword: "",
  });
  expect(query("找11月的文件")).toMatchObject({
    from: Date.parse("2025-11-01T00:00:00+08:00"),
    to: Date.parse("2025-12-01T00:00:00+08:00"),
  });
  expect(query("找本月的链接")).toMatchObject({ to: now, keyword: "" });
  expect(fileRequest("找2月31日的视频", now)).toHaveProperty("hint");
  expect(fileRequest("找2027年11月3日的视频", now)).toHaveProperty("hint");
});

describe("cloud document labels", () => {
  const url = "https://team.feishu.cn/wiki/wiki123?from=share";
  const bare = msg("text", { text: `<p>${url}</p>` });
  it("uses the visible share label and never treats markup as a title", async () => {
    const plain = await hit("找云文档", [bare]);
    expect(plain).toMatchObject({ title: "飞书知识库页面", untitled: true, resource: { url } });
    const anchor = msg("text", { text: `<p><a href="${url}">校准手册</a></p>` });
    const label = await hit("找云文档 校准", [anchor]);
    expect(label).toMatchObject({ title: "校准手册", resource: { url } });
    const request = vi.fn();
    await fillTitles([label], request);
    expect(request).not.toHaveBeenCalled();
  });
  it("requests only verified Feishu IDs and uses the title during search", async () => {
    const resolve = vi.fn(async () => ({
      data: {
        metas: [
          { doc_token: "doc123", request_doc_info: { doc_token: "wiki123" }, title: "样机立项报告" },
        ],
      },
    }));
    const get = async () => ({
      data: {
        items: [
          bare,
          msg("text", { text: "https://other.example.com/wiki/other" }, { message_id: "om_external" }),
          msg(
            "text",
            { text: "https://team.feishu.cn/docx/private" },
            { message_id: "om_private", chat_id: "other" },
          ),
        ],
      },
    });
    const result = await findFiles(get, group, query("找云文档 立项"), "", undefined, [], (hits) =>
      fillTitles(hits, resolve),
    );
    expect(resolve).toHaveBeenCalledExactlyOnceWith("/drive/v1/metas/batch_query", "POST", {
      request_docs: [{ doc_token: "wiki123", doc_type: "wiki" }],
    });
    expect(result.hits[0]).toMatchObject({ title: "样机立项报告", resource: { url } });
  });
  it("accepts only the expected wiki node and degrades safely without metadata scopes", async () => {
    const missing = await hit("找云文档", [bare]);
    await fillTitles([missing], async () => ({
      data: { node: { node_token: "other", title: "错误标题" } },
    }));
    expect(missing.untitled).toBe(true);
    await fillTitles([missing], async (path) => {
      if (path.includes("batch_query")) throw new Problem("denied");
      expect(path).toBe("/wiki/v2/spaces/get_node?token=wiki123");
      return { data: { node: { node_token: "wiki123", title: "我的报告" } } };
    });
    expect(missing.title).toBe("我的报告");
    const get = async () => ({ data: { items: [bare] } });
    const denied = async () => {
      throw new Problem("denied");
    };
    const result = await findFiles(get, group, query("找云文档 报告"), "", undefined, [], (hits) =>
      fillTitles(hits, denied),
    );
    expect(result).toMatchObject({ missingTitles: true, hits: [] });
  });
  it("does not leave date text in keywords or read last month as one item", () => {
    expect(query("找过去 60 天的文件")).toMatchObject({ from: now - 60 * 86400000, keyword: "" });
    expect(query("找上个月的图片")).toMatchObject({ latest: false, keyword: "" });
    expect(query("上一条链接在哪里？")).toMatchObject({ latest: true, keyword: "" });
  });
});
