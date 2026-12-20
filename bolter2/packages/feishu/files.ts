import { createHash } from "node:crypto";
import { z } from "zod";
import { id, type Member, Problem } from "../protocol/index.ts";
import { visitMessages } from "./messages.ts";
import { discussionWindow } from "./participants.ts";
import { inputOnly } from "./questions.ts";

const position = z
  .union([z.string(), z.number().int().nonnegative()])
  .transform(String)
  .pipe(z.string().regex(/^\d{1,20}$/));
const item = z.object({
  message_id: id,
  chat_id: id,
  create_time: z.coerce
    .number()
    .int()
    .min(0)
    .max(8640000000000000 - 28800000),
  msg_type: z.enum(["file", "text", "post", "media", "image"]),
  deleted: z.boolean().optional(),
  upper_message_id: z.string().optional(),
  sender: z.object({ sender_type: z.literal("user"), id: id.optional() }),
  body: z.object({ content: z.string().max(100000) }),
  mentions: z.array(z.object({ id: z.string().optional(), name: z.string().optional() })).optional(),
  message_app_link: z.string().optional(),
  message_position: position.optional().catch(undefined),
  thread_id: id.optional(),
  thread_message_position: position.optional().catch(undefined),
});
const fileKey = z.string().regex(/^[\w-]{1,512}$/);
const media = z.object({
  file_key: fileKey.optional(),
  image_key: fileKey.optional(),
  file_name: z.string().trim().max(500).optional(),
});
const rich = z.object({
  title: z.string().optional(),
  content: z.array(
    z.array(media.extend({ tag: z.string(), text: z.string().optional(), href: z.string().optional() })),
  ),
});
export const webLink = z
  .string()
  .max(2048)
  .refine((s) => {
    if (!/^https?:\/\/[^\s\\]+$/i.test(s)) return false;
    const url = URL.parse(s);
    return !!url && !url.username && !url.password;
  });
export const docLink = webLink.refine((raw) => {
  const url = URL.parse(raw);
  if (!url) return false;
  return (
    url.protocol === "https:" &&
    !url.port &&
    /^[a-z0-9-]+\.(?:feishu\.cn|larksuite\.com)$/.test(url.hostname) &&
    /^\/(?:docx?|docs|wiki|sheets|base|file|slides|mindnotes|minutes|drive\/file)\/[\w-]+\/?$/.test(
      url.pathname,
    )
  );
});
export const historyLink = z
  .string()
  .max(2048)
  .refine((raw) => {
    const u = URL.parse(raw);
    if (u?.origin !== "https://applink.feishu.cn" || u.username || u.password || u.hash) return false;
    const p = u.searchParams;
    if (u.pathname === "/client/message/link/open")
      return [...p].length === 1 && /^[\w=-]+$/.test(p.get("token") ?? "");
    if (u.pathname === "/client/chat/open")
      return (
        [...p].length === 2 &&
        id.safeParse(p.get("openChatId")).success &&
        position.safeParse(p.get("position")).success
      );
    return (
      u.pathname === "/client/thread/open" &&
      [...p].length === 5 &&
      id.safeParse(p.get("open_chat_id")).success &&
      p.get("open_chat_id") === p.get("openchatid") &&
      id.safeParse(p.get("open_thread_id")).success &&
      p.get("open_thread_id") === p.get("openthreadid") &&
      position.safeParse(p.get("thread_position")).success
    );
  });
export const safeLink = z.union([docLink, historyLink]);

// Without a server-supplied position the chat link would only open the group.
function sourceLink(m: z.infer<typeof item>) {
  const url = historyLink.safeParse(m.message_app_link).data;
  if (url) {
    const params = new URL(url).searchParams;
    if (
      params.get("token") ||
      params.get("openChatId") === m.chat_id ||
      (params.get("open_chat_id") === m.chat_id && params.get("open_thread_id") === m.thread_id)
    )
      return url;
  }
  if (m.thread_id && m.thread_message_position) {
    const query = new URLSearchParams({
      openchatid: m.chat_id,
      open_chat_id: m.chat_id,
      openthreadid: m.thread_id,
      open_thread_id: m.thread_id,
      thread_position: m.thread_message_position,
    });
    return `https://applink.feishu.cn/client/thread/open?${query}`;
  }
  if (m.message_position)
    return (
      "https://applink.feishu.cn/client/chat/open?" +
      new URLSearchParams({ openChatId: m.chat_id, position: m.message_position })
    );
}

export const reference = z.object({ message: id, fingerprint: z.string().regex(/^[a-f0-9]{64}$/) });
export type Reference = z.infer<typeof reference>;
type Category = "cloud" | "table" | "file" | "video" | "image" | "document" | "link" | "message";
export type FileHit = Reference & {
  title: string;
  at: number;
  sender?: string;
  source?: string;
  adjacent?: boolean;
  resource:
    | { kind: "file" | "video" | "image"; key: string; filename?: string; nativeImage: boolean }
    | { kind: "document" | "link"; url: string }
    | { kind: "message" };
};
export type FileSearch = {
  from: number;
  to: number;
  label: string;
  keyword: string;
  kind: Category;
  latest: boolean;
};
export type Found = { hits: FileHit[]; partial: boolean };
const compact = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[\s《》「」“”]/g, "")
    .toLowerCase();
const category =
  /(?:视频|录像|录屏|短片|图片|截图|照片|图像|相片|云文档|飞书文档|文档|表格|文件|附件|资料|链接|连接|网址|原消息|历史记录|聊天记录|消息)/;
function categoryOf(word: string): Category {
  if (/视频|录像|录屏|短片/.test(word)) return "video";
  if (/图片|截图|照片|图像|相片/.test(word)) return "image";
  if (/云文档|飞书文档/.test(word)) return "cloud";
  if (word === "表格") return "table";
  if (word === "文档") return "document";
  if (/链接|连接|网址/.test(word)) return "link";
  if (/消息|记录/.test(word)) return "message";
  return "file";
}
// Only the owner's direct retrieval request is parsed here. Conversation and
// model results can neither request a download nor select a recipient.
export function fileRequest(text: string, now = Date.now()): FileSearch | { hint: string } | undefined {
  const q = text.trim().replace(/[吗呢吧。？?！!]+$/, "");
  if (
    inputOnly(q) ||
    /[\r\n]|^(?:派给|交给|决定|记住|修改|提醒|失效|替代|派任务|总结|分析|整理)|(?:不要|不用|别|禁止)(?:再|帮我)?(?:找|发|转|存|给)/.test(
      q,
    )
  )
    return;
  const quoted = /[《「“]([^》」”]+)[》」”]/.exec(q)?.[1];
  const subject = quoted ? q.replace(quoted, "") : q;
  const kindWord = category.exec(
    subject.replace(/(?:聊天记录|历史记录)(?:里|中|内)(?:面)?的?/g, ""),
  )?.[0];
  const explicit = /^(?:搜索|搜消息|找消息|查消息|搜一下|查找|搜一搜)\s*/.test(q);
  if (!kindWord && !explicit && !/\.(?:mp4|mov|mkv|jpe?g|png|pdf|docx?|xlsx?|pptx?)\b/i.test(q)) return;
  if (kindWord === "连接" && /检查连接|连接飞书|飞书连接|网络连接|连接状态|连接失败/.test(q)) return;
  const asks =
    /^(?:请你|请|麻烦|能否|可以|能不能|帮我|帮忙|你能|直接|再|我想要|我想|我要|在群里)*(?:查找|找|搜|查|给我|发我|发给我|转给我|转到|转发|保存|下载|打开|定位)/.test(
      q,
    );
  if (
    !asks &&
    !/(?:发|转|保存|移|给|存)(?:送|发|给|到|至)?(?:我|本人|私聊|app|bolter)|(?:有哪些|有什么)(?:文件|附件|链接|视频|图片|文档|云文档)$|(?:链接|连接|在哪[里儿]?|在哪里能找到|有哪些|是哪[个一篇份条]|有什么|在哪能看到)$|^(?:最近|最新|最后)[一1个篇份条张的]*(?:文件|图片|视频|文档|附件|链接)$|^(?:文件|附件|文档|图片|视频|链接|原消息|历史记录链接)(?:\s|$)/i.test(
      q,
    )
  )
    return;
  const range = discussionWindow(subject, now) ?? {
    from: now - 30 * 86400000,
    to: now,
    label: "最近30天",
  };
  if ("hint" in range) return { hint: range.hint ?? "请指定最近 30 天内的时间段。" };
  const kind = kindWord ? categoryOf(kindWord) : explicit ? "message" : "file";
  const direct =
    /^(?:找|搜索|搜|查)(?:文件|消息|聊天记录|历史记录|链接|连接|视频|图片|云文档|文档|照片|截图|附件)\s+(.+)$/.exec(
      q,
    )?.[1];
  const keyword =
    quoted ??
    (direct && range.label === "最近30天" ? direct : undefined) ??
    q
      .replace(
        /^(?:帮我|请你|请|你能不能|能不能|可以|麻烦|能否|你能|帮忙|直接|再|给我|把|将|我想要|我想|我要|查找|找一下|找找|找|查一下|查询|查|搜索|搜一搜|搜|查看|打开|定位|下载|保存|转发|发送|发给我|发我|转给我|一下|在|从|给|我|\s)+/,
        "",
      )
      .replace(
        /(?:今天|昨天|前天|上周|本周|这周|刚才|(?:过去|最近|近|前|这)?[零一二两三四五六七八九十\d]+(?:天|日|分钟|小时|周))的?/g,
        "",
      )
      .replace(/(?:本群|项目群|群聊|群里|群中|群内|聊天记录|历史记录)(?:里面|面|中|里)?的?/g, "")
      .replace(
        /(?:上次|之前|前面|最近|最新|最后|刚刚|刚才|发布的|发过|发了|发的|分享的|上传的|收到的|转发的|提到的|有关|关于|那个|那份|那段)的?/g,
        "",
      )
      .replace(
        /(?:一|1)(?:篇|份|条|个|张|段)的?|有哪些|是什么|在哪里能找到|在哪能看到|在哪[里儿]?|是哪[个一篇份条]|有什么/g,
        "",
      )
      .replace(new RegExp(category, "g"), "")
      .replace(
        /[，,\s]*(?:请|直接|并|帮我|也|然后|把它|的)*(?:发送|转发|转移|保存|转|存|发|给|下载)(?:给|到|至)?(?:本人|我|的|到|私聊|私信|窗口|app|bolter|里|中|一下|吧|\s)+$/i,
        "",
      )
      .replace(/^[\s的：:，,]*|[\s的：:，,]*$/g, "");
  return {
    ...range,
    keyword: keyword.trim(),
    kind,
    latest:
      !/(?:哪些|所有|全部|有几)/.test(q) &&
      /(?:最近|最后|最新|刚才)(?:的)?(?:一|1|那)?(?:篇|条|份|个|张|段)|(?:上次|最近|最新|最后)(?:发|发布|分享|上传)?的/.test(
        q,
      ),
  };
}

const videoExt = /\.(?:mp4|mov|m4v|mkv|webm|avi|wmv|flv|mpeg|mpg|3gp)$/i;
const imageExt = /\.(?:jpe?g|png|webp|gif|tiff?|heic|bmp|avif)$/i;
const docExt = /\.(?:pdf|docx?|xlsx?|pptx?|txt|md|csv|pages|numbers|key|rtf|odt|html?|ods|odp)$/i;

function extract(raw: unknown, group: string, bot?: Member): FileHit[] {
  const m = item.safeParse(raw).data;
  if (
    !m ||
    m.deleted ||
    m.chat_id !== group ||
    m.upper_message_id ||
    (bot && m.mentions?.some((x) => x.id === bot.id || x.name === bot.name))
  )
    return [];
  let body: unknown;
  try {
    body = JSON.parse(m.body.content);
  } catch {
    return [];
  }
  // Bind the card to the original content, including other parts of a rich post.
  const digest = createHash("sha256")
    .update(
      JSON.stringify([m.chat_id, m.message_id, m.sender.id, m.create_time, m.msg_type, m.body.content]),
    )
    .digest("hex");
  const make = (title: string, resource: FileHit["resource"]): FileHit => ({
    message: m.message_id,
    at: m.create_time,
    sender: m.sender.id,
    source: sourceLink(m),
    title: title.replace(/\s+/g, " ").trim().slice(0, 240),
    resource,
    fingerprint: createHash("sha256").update(digest).update(JSON.stringify(resource)).digest("hex"),
  });
  const hits: FileHit[] = [];
  function addMedia(tag: string, el: z.infer<typeof media>, caption = "") {
    const filename = el.file_name || undefined;
    const image = tag === "image" || tag === "img";
    const key = image ? el.image_key : el.file_key;
    if (!key || !(image || tag === "file" || tag === "media")) return;
    const kind =
      image || imageExt.test(filename ?? "")
        ? "image"
        : tag === "media" || videoExt.test(filename ?? "")
          ? "video"
          : "file";
    const name = filename || { image: "图片", video: "视频", file: "附件" }[kind];
    hits.push(
      make([name, caption].filter(Boolean).join(" · "), { kind, key, filename, nativeImage: image }),
    );
  }
  if (m.msg_type !== "text" && m.msg_type !== "post") {
    const el = media.safeParse(body).data;
    if (el) addMedia(m.msg_type, el);
    return hits;
  }
  const links = new Map<string, string>();
  const label = (s: string) =>
    s
      .replace(/https?:\/\/\S+|@_user_\d+|\b(?:ou|om|oc)_[\w-]+\b/g, "")
      .replace(/\s+/g, " ")
      .trim();
  let text = "";
  if (m.msg_type === "text") text = z.object({ text: z.string() }).safeParse(body).data?.text ?? "";
  else {
    const post = rich.safeParse(body).data ?? z.object({ zh_cn: rich }).safeParse(body).data?.zh_cn;
    if (!post) return [];
    const parts = post.content.flat();
    text = [post.title, ...parts.map((p) => p.text)].filter(Boolean).join(" ");
    const caption = label(text).slice(0, 180);
    for (const p of parts) {
      addMedia(p.tag, p, caption);
      if (p.tag === "a" && p.href && webLink.safeParse(p.href).success) links.set(p.href, p.text ?? "");
    }
  }
  for (const match of text.matchAll(/https?:\/\/[^\s<>()，。；、》】]+/gi)) {
    const url = match[0].replace(/[.,;!?]+$/, "");
    if (webLink.safeParse(url).success && !links.has(url)) links.set(url, "");
  }
  const title = label(text);
  for (const [url, name] of links) {
    const doc = docLink.safeParse(url).success;
    const desc = label(name) || title || new URL(url).hostname;
    hits.push(make(desc, { kind: doc ? "document" : "link", url }));
  }
  if (title) hits.push(make(title, { kind: "message" }));
  return hits;
}
export function original(raw: unknown, group: string, ref: Reference, bot?: Member) {
  const data = z
    .object({ data: z.object({ items: z.array(z.unknown()).length(1) }) })
    .safeParse(raw).data;
  const hit = extract(data?.data.items[0], group, bot).find(
    (h) => h.message === ref.message && h.fingerprint === ref.fingerprint,
  );
  if (!hit) throw new Problem("sourceUnavailable");
  return hit;
}
function fits(hit: FileHit, kind: Category) {
  const r = hit.resource;
  if (kind === r.kind || kind === "message") return true;
  if (kind === "cloud" || kind === "link") return r.kind === "document";
  if (kind === "file") return r.kind !== "message" && r.kind !== "link";
  if (kind === "table") {
    if (r.kind === "document")
      return /\/(?:sheets|base|wiki)\//.test(new URL(r.url).pathname) || /表|待办|todo/i.test(hit.title);
    return r.kind === "file" && /\.(?:xlsx?|numbers|csv|ods|html?)$/i.test(hit.title);
  }
  if (kind === "document" && r.kind === "file") return docExt.test(hit.title);
  if (r.kind !== "link") return false;
  const path = new URL(r.url).pathname;
  if (kind === "image") return imageExt.test(path);
  if (kind === "video") return videoExt.test(path);
  return kind === "document" && docExt.test(path);
}
type Row = { at: number; author?: string; thread?: string; hits: FileHit[] };
function description(row: Row | undefined, current: Row) {
  if (
    !row?.author ||
    row.author !== current.author ||
    row.thread !== current.thread ||
    Math.abs(row.at - current.at) > 90000 ||
    row.hits.length !== 1
  )
    return;
  const h = row.hits[0];
  if (h?.resource.kind === "message") return h.title;
}
const normalize = (s: string) =>
  compact(s).replace(/to-?do(?:list)?|任务清单|待办事项|待办清单/g, "待办");
export async function findFiles(
  get: (path: string) => Promise<unknown>,
  group: string,
  q: FileSearch,
  exclude: string,
  bot?: Member,
  members: Member[] = [],
): Promise<Found> {
  const matches: FileHit[] = [],
    nearby: FileHit[] = [],
    mentions: FileHit[] = [];
  const terms = q.keyword.split(/\s+/).map(normalize).filter(Boolean);
  const names = new Map(members.map((m) => [m.id, m.name]));
  const rows: Row[] = [];
  const partial = await visitMessages(get, group, q.from, q.to, exclude, (m, raw) => {
    rows.push({
      at: m.create_time,
      author: m.sender?.id,
      thread: m.thread_id,
      hits: extract(raw, group, bot),
    });
  });
  // Files and captions can arrive as consecutive messages, even across pages.
  // Keep uncertain matches distinct and bind all actions to the actual file.
  rows.sort((a, b) => b.at - a.at);
  for (const [i, row] of rows.entries()) {
    const captions = [description(rows[i - 1], row), description(rows[i + 1], row)]
      .filter(Boolean)
      .map((s) => normalize(s ?? ""));
    for (const h of row.hits) {
      const name = (h.sender && names.get(h.sender)) || "";
      const haystack = normalize([name, h.title, "url" in h.resource ? h.resource.url : ""].join(" "));
      const fitsType = fits(h, q.kind);
      if (terms.every((t) => haystack.includes(t))) {
        if (fitsType) matches.push(h);
        else if (terms.length && h.resource.kind === "message") mentions.push(h);
        if (q.kind === "message") break;
      } else if (
        fitsType &&
        captions.some((c) => terms.every((t) => haystack.includes(t) || c.includes(t)))
      ) {
        nearby.push({ ...h, adjacent: true });
      }
    }
  }
  const ordered = matches.length ? matches : nearby.length ? nearby : mentions;
  const seen = new Set<string>();
  const hits: FileHit[] = [];
  for (const h of ordered) {
    const key = "url" in h.resource ? h.resource.url : h.fingerprint;
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push(h);
    if (hits.length === (q.latest ? 1 : 3)) break;
  }
  return { hits, partial };
}
