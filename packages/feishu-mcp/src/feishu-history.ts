import { z } from "zod";

const DAY = 86400;
const OFFSET = 8 * 3600;
const MAX_RECORDS = 100;
const MAX_CHARS = 16000;
export type HistoryWindow = { start?: number; end: number; omit?: string };
export type HistoryResult = {
  rows: { time: string; speaker: string; text: string }[];
  limited: boolean;
};

export function shanghaiTime(seconds: number) {
  return new Date((seconds + OFFSET) * 1000).toISOString().slice(0, 16).replace("T", " ");
}
export function joinTime(value: string) {
  return Date.parse(`${value}:00+08:00`) / 1000;
}

// Only a direct request for this group's history can trigger an outbound read.
// The group id never comes from the text, a model, or a quoted message.
export function historyWindow(
  text: string,
  joinedAt: string | undefined,
  now = Date.now(),
): HistoryWindow | "needTime" | "invalid" | undefined {
  const input = text.trim().slice(0, 1000);
  if (
    /^(?:\/|别)|不要|不用|无需|请别|禁止|别再|别查|别读|别看|don['’]t|do not/i.test(input) ||
    /私聊|私信|另一个群|其他群|别的群|其它群|其它组|another (?:group|chat)/i.test(input)
  )
    return;
  const beforeJoin =
    /(?:入群|进群|加群|加入(?:这个|本|该|此)?(?:飞书)?群(?:聊)?)(?:以|之)?前|before (?:you|the bot) joined/i.test(
      input,
    );
  const history =
    /历史(?:聊天|发言|记录|消息|对话)|(?:聊天|对话|群聊|发言)记录|(?:群里|本群|这个群|群内|群聊|群中|群的|大家).{0,32}(?:发言|讨论|聊天|聊了|说了|消息|记录|内容|决策|对话)|(?:之前|以前|昨天|今天|前天|最近|上周|过去).{0,12}(?:发言|聊天|聊了|说了)|群消息|群历史|(?:chat|group) history|(?:messages|discussion) in (?:this|the) (?:group|chat)/i.test(
      input,
    );
  const request =
    /总结|汇总|整理|梳理|提炼|概括|回顾|回溯|复盘|查|读|看看|看到|看见|看下|看一下|列出|分析|找|提取|检索|拉取|说了什么|聊了|讨论了|summari[sz]e|review|read|show|recap|search|see\b/i.test(
      input,
    );
  if (
    !(
      beforeJoin ||
      history ||
      /(?:总结|回顾|复盘).{0,8}(?:这个群|群聊|本群)|summari[sz]e (?:this|the) (?:chat|group)/i.test(
        input,
      )
    ) ||
    !(
      request || /^(?:群历史|历史记录|群聊记录|聊天记录|历史消息|群消息|group history)/i.test(input)
    )
  )
    return;
  const endNow = Math.floor(now / 1000) + 1;
  const today = Math.floor((endNow - 1 + OFFSET) / DAY) * DAY - OFFSET;
  let end = endNow;
  if (beforeJoin) {
    if (!joinedAt) return "needTime";
    end = Math.min(end, joinTime(joinedAt));
  }
  let start: number | undefined;
  const dates = [
    ...input.matchAll(/(?<!\d)(?:(\d{4})[-/.年])?(\d{1,2})[-/.月](\d{1,2})(?:日|号)?(?!\d)/g),
  ];
  const day = (match: RegExpMatchArray) => {
    const formatted = [
      match[1] ?? shanghaiTime(today).slice(0, 4),
      match[2]?.padStart(2, "0"),
      match[3]?.padStart(2, "0"),
    ].join("-");
    return z.iso.date().safeParse(formatted).success
      ? Date.parse(`${formatted}T00:00:00+08:00`) / 1000
      : NaN;
  };
  const days = input.match(/(?:最近|过去|近|last)\s*(\d{1,3}|一|两|三|七|十)\s*(?:天|days?)/i);
  if (dates[0]) {
    const a = day(dates[0]);
    const b = dates[1] ? day(dates[1]) : a;
    if (!Number.isFinite(a + b) || b < a || dates.length > 2) return "invalid";
    if (!dates[1] && /(?:日|号|\d)\s*(?:之|以)?前/.test(input)) end = Math.min(a, end);
    else {
      start = a;
      if (dates[1] || !/(?:日|号|\d)\s*(?:以来|之后|以后|至今|到现在)/.test(input))
        end = Math.min(end, b + DAY);
    }
  } else if (/昨天|昨日|前天|yesterday/i.test(input)) {
    start = today - (/前天/.test(input) ? 2 : 1) * DAY;
    end = Math.min(end, start + DAY);
  } else if (/今天|今日|today/i.test(input)) start = today;
  else if (/上周|本周|这周|last week|this week/i.test(input)) {
    const monday = today - ((new Date((today + OFFSET) * 1000).getUTCDay() + 6) % 7) * DAY;
    start = monday - (/上周|last week/i.test(input) ? 7 : 0) * DAY;
    end = Math.min(end, start + 7 * DAY);
  } else if (days?.[1]) {
    const n =
      ({ 一: 1, 两: 2, 三: 3, 七: 7, 十: 10 } as Record<string, number>)[days[1]] ??
      Number(days[1]);
    if (n < 1) return "invalid";
    start = end - n * DAY;
  } else if (/(?:过去|最近|近)一?个?月|last month/i.test(input)) start = end - 30 * DAY;
  else if (/(?:过去|最近|近)一?周/i.test(input)) start = end - 7 * DAY;
  if (!Number.isFinite(end) || (start !== undefined && start >= end)) return "invalid";
  return { start, end };
}

const page = z.object({
  code: z.literal(0),
  data: z.object({
    has_more: z.boolean(),
    page_token: z.string().max(8192).nullish(),
    items: z
      .array(
        z.object({
          message_id: z.string().min(1),
          chat_id: z.string().nullish(),
          create_time: z.string().regex(/^\d{10,13}$/),
          msg_type: z.string(),
          sender: z
            .object({ id: z.string().nullish(), sender_type: z.string().nullish() })
            .nullish(),
          body: z.object({ content: z.string().nullish() }).nullish(),
          mentions: z
            .array(
              z.object({ id: z.string().nullish(), key: z.string(), name: z.string().nullish() }),
            )
            .nullish(),
          deleted: z.boolean().nullish(),
        }),
      )
      .max(50)
      .nullish(),
  }),
});

export async function loadHistory(
  get: (path: string, signal: AbortSignal) => Promise<unknown>,
  extract: (kind: string, content: string) => string,
  botId: string | undefined,
  chatId: string,
  window: HistoryWindow,
  signal: AbortSignal,
): Promise<HistoryResult> {
  if (!/^oc_[\w-]+$/.test(chatId)) throw Error("invalid_group");
  const params = new URLSearchParams({
    container_id_type: "chat",
    container_id: chatId,
    end_time: String(window.end),
    sort_type: "ByCreateTimeDesc",
    page_size: "50",
  });
  if (window.start !== undefined) params.set("start_time", String(window.start));
  const seen = new Set<string>();
  const cursors = new Set<string>();
  const speakers = new Map<string, number>();
  const rows: HistoryResult["rows"] = [];
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)]);
  let budget = MAX_CHARS,
    limited = false;
  for (let i = 0; i < 6; i++) {
    deadline.throwIfAborted();
    const { data } = page.parse(await get(`/open-apis/im/v1/messages?${params}`, deadline));
    deadline.throwIfAborted();
    for (const entry of data.items ?? []) {
      if (entry.chat_id && entry.chat_id !== chatId) throw Error("wrong_group");
      if (
        entry.deleted ||
        !entry.body?.content ||
        entry.sender?.sender_type !== "user" ||
        entry.message_id === window.omit ||
        seen.has(entry.message_id)
      )
        continue;
      seen.add(entry.message_id);
      const at = Math.floor(
        Number(entry.create_time) / (entry.create_time.length === 10 ? 1 : 1000),
      );
      if (at >= window.end || (window.start !== undefined && at < window.start)) continue;
      if (botId && entry.mentions?.some((m) => m.id === botId)) continue;
      let text = extract(entry.msg_type, entry.body.content).trim();
      if (!text) continue;
      for (const m of entry.mentions ?? [])
        if (m.key) text = text.replaceAll(m.key, () => (m.name ? `@${m.name}` : "@"));
      if (rows.length >= MAX_RECORDS || budget <= 0) {
        limited = true;
        break;
      }
      const id = entry.sender.id;
      if (id && !speakers.has(id)) speakers.set(id, speakers.size + 1);
      const n = Math.min(1500, budget);
      if (text.length > n) limited = true;
      rows.push({
        time: shanghaiTime(at),
        speaker: id ? `P${speakers.get(id)}` : "?",
        text: text.slice(0, n),
      });
      budget -= Math.min(n, text.length);
    }
    if (!data.has_more) break;
    if (i === 5 || rows.length >= MAX_RECORDS || budget <= 0) {
      limited = true;
      break;
    }
    if (!data.page_token || cursors.has(data.page_token)) throw Error("invalid_history_cursor");
    cursors.add(data.page_token);
    params.set("page_token", data.page_token);
  }
  return { rows: rows.reverse(), limited };
}
