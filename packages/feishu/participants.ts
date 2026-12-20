import { day } from "../core/store.ts";
import type { Member } from "../protocol/index.ts";
import { visitMessages } from "./messages.ts";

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
    /分别|各自|什么内容|说了什么|说了啥|讨论了什么|讨论了哪些|意见|观点|总结|提议|提出|建议|结论|待办|任务|进展|要点|为什么/.test(
      q,
    ) ||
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
export function discussionWindow(
  text: string,
  now = Date.now(),
  purpose: "discussion" | "files" = "discussion",
) {
  const q = text.replace(/\s/g, "");
  const today = Date.parse(`${day(now)}T00:00:00+08:00`);
  const dayMs = 86400000;
  const monday = today - ((new Date(today + 8 * 3600000).getUTCDay() + 6) % 7) * dayMs;
  if (/\d{1,2}月\d|\d{4}[-/]\d|上个?月|本月|去年|今年|个月|\d+天前/.test(q))
    return { hint: "请换成具体的相对时段，例如「过去7天」「昨天」或「上周」，最多回顾 30 天。" };
  if (q.includes("上周") || /last week/i.test(text))
    return { from: monday - 7 * dayMs, to: monday, label: "上周" };
  if (/本周|这周/.test(q) || /this week/i.test(text)) return { from: monday, to: now, label: "本周" };
  if (q.includes("前天")) return { from: today - 2 * dayMs, to: today - dayMs, label: "前天" };
  if (q.includes("昨天") || /yesterday/i.test(text))
    return { from: today - dayMs, to: today, label: "昨天" };
  if (q.includes("今天") || /today/i.test(text)) return { from: today, to: now, label: "今天" };
  if (q.includes("刚才")) return { from: now - 30 * 60000, to: now, label: "过去30分钟" };
  const m = /(?:过去|最近|近|这|前)?([零一二两三四五六七八九十\d]+)(天|日|分钟|小时|周)/.exec(q);
  if (!m) return;
  const n = numberOf(m[1] ?? "");
  const hours = n * (m[2] === "分钟" ? 1 / 60 : m[2] === "小时" ? 1 : m[2] === "周" ? 168 : 24);
  if (!Number.isSafeInteger(n) || hours <= 0) return { hint: "请提供有效的时间范围。" };
  if (purpose === "discussion" && hours > 720) return { hint: "每次最多回顾最近 30 天，请缩短时段。" };
  return { from: Math.max(0, now - hours * 3600000), to: now, label: `过去${n}${m[2]}` };
}
export type Participation = { senders: string[]; partial: boolean };
export async function speakers(
  get: (path: string) => Promise<unknown>,
  group: string,
  from: number,
  to: number,
  exclude: string,
): Promise<Participation> {
  const senders = new Set<string>();
  let missing = false;
  const partial = await visitMessages(get, group, from, to, exclude, (m) => {
    if (m.sender?.id) senders.add(m.sender.id);
    else missing = true;
  });
  return { senders: [...senders], partial: partial || missing };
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
