import { z } from "zod";
import { id, type Member, Problem } from "../protocol/index.ts";

const page = z.object({
  data: z.object({
    items: z.array(z.unknown()).default([]),
    has_more: z.boolean().default(false),
    page_token: z.string().optional(),
  }),
});
const message = z.object({
  message_id: id,
  chat_id: id,
  create_time: z.coerce.number(),
  deleted: z.boolean().optional(),
  msg_type: z.string(),
  thread_id: z.string().optional(),
  sender: z.object({ sender_type: z.string(), id: z.string().optional() }).optional(),
});
type Metadata = z.infer<typeof message>;
type Visitor = (meta: Metadata, raw: unknown) => void;

// All readers share visibility rules. Counting participants never parses message bodies.
export async function visitMessages(
  get: (path: string) => Promise<unknown>,
  group: string,
  from: number,
  to: number,
  exclude: string,
  visit: Visitor,
  budget = 40,
) {
  const seen = new Set<string>(),
    threads = new Set<string>();
  let partial = false;
  const deadline = Date.now() + 20000;
  async function scan(container: string, type: "chat" | "thread") {
    const params = new URLSearchParams({
      container_id_type: type,
      container_id: container,
      sort_type: "ByCreateTimeDesc",
      page_size: "50",
    });
    if (type === "chat") {
      if (from > 0) params.set("start_time", String(Math.floor(from / 1000)));
      params.set("end_time", String(Math.ceil(to / 1000)));
    }
    const cursors = new Set<string>();
    for (;;) {
      if (budget-- <= 0 || Date.now() > deadline) {
        partial = true;
        return;
      }
      const { data } = page.parse(await get(`/im/v1/messages?${params}`));
      for (const raw of data.items) {
        const parsed = message.safeParse(raw);
        if (!parsed.success) {
          partial = true;
          continue;
        }
        const m = parsed.data;
        if (m.chat_id !== group || seen.has(m.message_id)) continue;
        seen.add(m.message_id);
        if (type === "chat" && m.thread_id) threads.add(m.thread_id);
        if (
          m.message_id === exclude ||
          m.deleted ||
          m.msg_type === "system" ||
          m.create_time < from ||
          m.create_time >= to
        )
          continue;
        if (!m.sender) {
          partial = true;
          continue;
        }
        if (m.sender.sender_type !== "user") continue;
        visit(m, raw);
      }
      if (!data.has_more) return;
      if (!data.page_token || cursors.has(data.page_token)) {
        partial = true;
        return;
      }
      cursors.add(data.page_token);
      params.set("page_token", data.page_token);
    }
  }
  try {
    await scan(group, "chat");
  } catch {
    throw new Problem("history");
  }
  for (const tid of threads) {
    if (budget <= 0 || Date.now() > deadline) {
      partial = true;
      break;
    }
    try {
      await scan(tid, "thread");
    } catch {
      partial = true;
    }
  }
  return partial;
}

const body = z.object({
  body: z.object({ content: z.string().max(100000) }),
  mentions: z.array(z.object({ id: z.string().optional(), name: z.string().optional() })).optional(),
});
const post = z.object({
  title: z.string().optional(),
  content: z.array(z.array(z.object({ tag: z.string(), text: z.string().optional() }))),
});
function plainText(type: string, content: string) {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return;
  }
  if (type === "text") return z.object({ text: z.string() }).safeParse(data).data?.text;
  const rich = post.safeParse(data).data ?? z.object({ zh_cn: post }).safeParse(data).data?.zh_cn;
  if (!rich) return;
  const lines = rich.content.map((line) =>
    line.map((el) => (el.tag === "text" || el.tag === "a" ? el.text : "")).join(""),
  );
  return [rich.title, ...lines].filter(Boolean).join(" ");
}
export type History = { lines: string[]; partial: boolean };
export async function conversation(
  get: (path: string) => Promise<unknown>,
  group: string,
  from: number,
  to: number,
  exclude: string,
  members: Member[],
  bot?: Member,
): Promise<History> {
  const names = new Map(members.map((m) => [m.id, m.name]));
  const rows: { at: number; line: string }[] = [];
  let skipped = false;
  const partial = await visitMessages(
    get,
    group,
    from,
    to,
    exclude,
    (m, raw) => {
      if (m.msg_type !== "text" && m.msg_type !== "post") return;
      const record = body.safeParse(raw).data;
      if (!record) {
        skipped = true;
        return;
      }
      // A request to this bot is not a project update. Ignore these even when
      // summarizing from a DM, where the current question is not in group history.
      if (bot && record.mentions?.some((ref) => ref.id === bot.id || ref.name === bot.name)) return;
      const text = plainText(m.msg_type, record.body.content);
      if (text === undefined) {
        skipped = true;
        return;
      }
      const visible = text
        .replace(/@_user_\d+|\b(?:ou|om|oc)_[\w-]+\b/g, "")
        .replace(/https?:\/\/\S+/g, "[链接]")
        .replace(/\s+/g, " ")
        .trim();
      if (!visible || visible === "[链接]") return;
      const author = m.sender?.id && names.get(m.sender.id);
      const when = new Date(m.create_time + 8 * 3600000).toISOString().slice(5, 16).replace("T", " ");
      const line = [when, author, visible].filter(Boolean).join(" · ");
      rows.push({ at: m.create_time, line: line.slice(0, 500) });
      if (line.length > 500) skipped = true;
    },
    8,
  );
  // Thread replies can be newer than messages from the last page of group history.
  rows.sort((a, b) => a.at - b.at);
  return { lines: rows.slice(-40).map((r) => r.line), partial: partial || skipped || rows.length > 40 };
}
