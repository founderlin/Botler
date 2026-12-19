import { z } from "zod";
import { day } from "../core/store.ts";
import { id, type Member, Problem } from "../protocol/index.ts";

const numerals = "零一二三四五六七八九十";
function numberOf(input: string): number {
  if (input === "两") return 2;
  if (/^\d+$/.test(input)) return Number(input);
  const parts = input.split("十");
  if (parts.length === 1) return numerals.indexOf(input);
  if (parts.length !== 2) return 0;
  return (parts[0] ? numerals.indexOf(parts[0]) : 1) * 10 + (parts[1] ? numerals.indexOf(parts[1]) : 0);
}
export function participantQuery(text: string, now = Date.now()) {
  const q = text.replace(/[\s，。？?！!、,]/g, "");
  if (
    !/(谁|哪些人|哪些成员|哪几个人|哪几位|几人|多少人|几个人|都有谁|参与者|发言人)/.test(q) ||
    !/(讨论|参与|发言|发过言|发[了过]?消息|说[了过]?话|聊天|回复|发言人)/.test(q)
  )
    return;
  return (
    discussionWindow(q, now) ?? {
      hint: "请指定统计时段，例如「过去3天有哪些人参与了讨论？」。支持今天、昨天或最近 30 天以内的时段。",
    }
  );
}
export function discussionWindow(text: string, now = Date.now()) {
  const q = text.replace(/\s/g, "");
  const today = Date.parse(`${day(now)}T00:00:00+08:00`);
  if (q.includes("昨天")) return { from: today - 86400000, to: today, label: "昨天" };
  if (q.includes("今天")) return { from: today, to: now, label: "今天" };
  const m = /(?:过去|最近|近|这|前)?([零一二两三四五六七八九十\d]+)(天|日|小时|周)/.exec(q);
  if (!m) return;
  const n = numberOf(m[1] ?? "");
  const hours = n * (m[2] === "小时" ? 1 : m[2] === "周" ? 168 : 24);
  if (hours <= 0 || hours > 720) return { hint: "每次最多统计最近 30 天，请缩短时段。" };
  return { from: now - hours * 3600000, to: now, label: `过去${n}${m[2]}` };
}
const page = z.object({
  data: z.object({
    items: z.array(z.unknown()).default([]),
    has_more: z.boolean(),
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
export type Participation = { senders: string[]; partial: boolean };
export async function speakers(
  get: (path: string) => Promise<unknown>,
  group: string,
  from: number,
  to: number,
  exclude: string,
): Promise<Participation> {
  const seen = new Set<string>(),
    senders = new Set<string>(),
    threads = new Set<string>();
  let partial = false,
    budget = 40;
  const deadline = Date.now() + 20000;
  async function scan(container: string, type: "chat" | "thread") {
    const params = new URLSearchParams({
      container_id_type: type,
      container_id: container,
      sort_type: "ByCreateTimeDesc",
      page_size: "50",
    });
    if (type === "chat") {
      params.set("start_time", String(Math.floor(from / 1000)));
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
        if (m.sender.id) senders.add(m.sender.id);
        else partial = true;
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
  return { senders: [...senders], partial };
}

export function participationText(label: string, result: Participation, members: Member[]) {
  const ids = new Set(result.senders);
  const known = members.filter((m) => ids.has(m.id));
  const names = known.map((m) =>
    members.some((o) => o.id !== m.id && o.name === m.name) ? `${m.name}（${m.id.slice(-4)}）` : m.name,
  );
  if (ids.size > known.length) names.push(`另有 ${ids.size - known.length} 人未匹配到当前群成员`);
  return [
    ids.size
      ? `${label}，可见记录中有 ${ids.size} 人发言。\n${names.join("、")}`
      : `${label}，在可见记录中未找到成员发言。`,
    result.partial
      ? "部分消息或话题未能读取，统计可能不完整。"
      : "仅统计可见消息和可读取的话题回复，不含机器人及本次提问。",
  ].join("\n");
}
