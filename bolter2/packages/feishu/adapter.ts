import { randomUUID } from "node:crypto";
import { EventDispatcher, WSClient } from "@larksuiteoapi/node-sdk";
import { z } from "zod";
import type { Delivery } from "../core/project.ts";
import {
  type Button,
  button,
  id,
  type Member,
  member,
  Problem,
  type Scope,
  type Snapshot,
  type Task,
} from "../protocol/index.ts";
import { type Card, interactive, taskCard } from "./cards.ts";

import { type Participation, speakers } from "./participants.ts";
export type Inbound = {
  event: string;
  chat: string;
  actor: string;
  message: string;
  private: boolean;
  text: string;
  action?: Button;
  person?: string;
};
export interface Channel extends Delivery {
  groupInfo(group: string): Promise<{ name: string; members: Member[] }>;
  post(chat: string, body: Card): Promise<string>;
  participants(group: string, from: number, to: number, exclude: string): Promise<Participation>;
  history(from: number, to: number, group: string, exclude?: string): Promise<string[]>;
  transcript(token: string): Promise<string[]>;
}
const base = z.object({ event_id: id, app_id: id, create_time: z.coerce.number().positive() });
const user = id.regex(/^ou_/);
const received = base.extend({
  sender: z.object({ sender_type: z.literal("user"), sender_id: z.object({ open_id: user }) }),
  message: z.object({
    chat_id: id,
    chat_type: z.enum(["p2p", "group"]),
    message_id: id,
    message_type: z.literal("text"),
    content: z.string().max(16000),
    mentions: z.array(z.object({ key: z.string().min(1), id: z.object({ open_id: user }) })).optional(),
  }),
});
const callback = base.extend({
  operator: z.object({ open_id: user }),
  context: z.object({ open_chat_id: id, open_message_id: id }),
  action: z.object({ value: button }),
});
export function decode(raw: unknown, appId: string, bot: string, now = Date.now()): Inbound | undefined {
  const meta = base.safeParse(raw);
  if (!meta.success || meta.data.app_id !== appId) return;
  // Message events use milliseconds. Card callbacks can use microseconds.
  const created = meta.data.create_time;
  const timestamp = created >= 1_000_000_000_000_000 ? created / 1000 : created;
  if (Math.abs(now - timestamp) > 300000) return;
  const click = callback.safeParse(raw);
  if (click.success) {
    const { event_id, operator, context, action } = click.data;
    return {
      actor: operator.open_id,
      chat: context.open_chat_id,
      message: context.open_message_id,
      event: event_id,
      private: false,
      text: "",
      action: action.value,
    };
  }
  const parsed = received.safeParse(raw);
  if (!parsed.success) return;
  const { message: m, sender } = parsed.data;
  const personal = m.chat_type === "p2p";
  const mentions = m.mentions ?? [];
  if (!personal && !mentions.some((v) => v.id.open_id === bot)) return;
  let text: string;
  try {
    text = z.object({ text: z.string().max(8000) }).parse(JSON.parse(m.content)).text;
  } catch {
    return;
  }
  // A placeholder may be a prefix of another one, e.g. @_user_1 and @_user_10.
  const present = mentions
    .filter((v) => text.includes(v.key))
    .sort((a, b) => b.key.length - a.key.length);
  const people = [];
  let addressed = false;
  for (const m of present) {
    if (!text.includes(m.key)) continue;
    text = text.replaceAll(m.key, " ");
    if (m.id.open_id === bot) addressed = true;
    else people.push(m);
  }
  if (!personal && !addressed) return;
  return {
    event: m.message_id,
    chat: m.chat_id,
    actor: sender.sender_id.open_id,
    message: m.message_id,
    private: personal,
    text: text.trim(),
    person: people.length === 1 ? people[0]?.id.open_id : undefined,
  };
}
const noop = () => {};
const logger = { debug: noop, info: noop, warn: noop, trace: noop, error: noop };
const token = z.object({ tenant_access_token: z.string().min(1), expire: z.number().positive() });
const envelope = z.object({ code: z.number() });
const messageId = z.object({ data: z.object({ message_id: id }) });
const root = "https://open.feishu.cn/open-apis";
export const config = z.object({ appId: id, secret: z.string().min(8).max(256) });
export class Feishu implements Channel {
  private session?: { value: string; until: number };
  private ws?: WSClient;
  private bot?: string;
  private stop = new AbortController();
  constructor(
    private auth: z.infer<typeof config>,
    private scope: Scope,
    private request: typeof fetch = fetch,
  ) {}
  private async raw(path: string, method = "GET", body?: unknown, token?: string) {
    const signal = AbortSignal.any([this.stop.signal, AbortSignal.timeout(10000)]);
    try {
      return await this.request(root + path, {
        signal,
        method,
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Problem(
        signal.aborted
          ? "timeout"
          : method === "GET" || path.startsWith("/auth/")
            ? "network"
            : "unknown",
      );
    }
  }
  private async api(path: string, method = "GET", body?: unknown) {
    const access = path.startsWith("/auth/") ? undefined : await this.access();
    const r = await this.raw(path, method, body, access);
    const write = method === "POST" && !path.startsWith("/auth/");
    if (r.status >= 500) throw new Problem(write ? "unknown" : "network");
    const data: unknown = await r.json().catch(() => undefined);
    const result = envelope.safeParse(data);
    if (!result.success) throw new Problem(write ? "unknown" : "network");
    if (!r.ok || result.data.code !== 0) {
      if (path.startsWith("/auth/")) throw new Problem("credentials");
      if (path.startsWith("/bot/")) throw new Problem("bot");
      if (path.includes("/members?")) throw new Problem("members");
      if (path.startsWith("/im/v1/chats/")) throw new Problem("groupInfo");
      if (write && (r.status === 403 || result.data.code === 99991672))
        throw new Problem("deliveryPermission");
      throw new Problem("network");
    }
    return data;
  }
  private async access() {
    if (!this.session || this.session.until < Date.now()) {
      const data = token.parse(
        await this.api("/auth/v3/tenant_access_token/internal", "POST", {
          app_id: this.auth.appId,
          app_secret: this.auth.secret,
        }),
      );
      this.session = { value: data.tenant_access_token, until: Date.now() + 1000 * (data.expire - 60) };
    }
    return this.session.value;
  }
  async identify() {
    const me = z
      .object({ bot: z.object({ open_id: user, app_name: z.string().trim().max(120).optional() }) })
      .safeParse(await this.api("/bot/v3/info"));
    if (!me.success) throw new Problem("bot");
    const { open_id, app_name } = me.data.bot;
    if (this.scope.bot && this.scope.bot.id !== open_id) throw new Problem("credentials");
    this.bot = open_id;
    return { id: open_id, name: app_name || this.auth.appId };
  }
  start(receive: (data: Inbound) => void, status: (v: Snapshot["connection"]) => void) {
    const bot = this.bot;
    if (!bot) throw new Problem("network");
    const onEvent = async (raw: unknown) => {
      const e = decode(raw, this.auth.appId, bot);
      if (e && !this.stop.signal.aborted) receive(e);
      return {};
    };
    const dispatcher = new EventDispatcher({ logger }).register({
      "im.message.receive_v1": onEvent,
      "card.action.trigger": onEvent,
    });
    this.ws = new WSClient({
      appId: this.auth.appId,
      appSecret: this.auth.secret,
      logger,
      handshakeTimeoutMs: 10000,
      onReady: () => status("connected"),
      onReconnected: () => status("connected"),
      onReconnecting: () => status("connecting"),
      onError: () => status("failed"),
    });
    void this.ws.start({ eventDispatcher: dispatcher }).catch(() => status("failed"));
  }
  close() {
    this.stop.abort();
    this.ws?.close({ force: true });
  }
  async groupInfo(group: string) {
    const data = z
      .object({ data: z.object({ name: z.string().trim().min(1).max(120) }) })
      .safeParse(await this.api(`/im/v1/chats/${id.parse(group)}`));
    if (!data.success) throw new Problem("groupInfo");
    const { data: info } = data.data;
    return { name: info.name, members: await this.members(group) };
  }
  async members(group: string) {
    const raw = await this.api(
      `/im/v1/chats/${id.parse(group)}/members?member_id_type=open_id&page_size=100`,
    );
    const parsed = z
      .object({
        data: z.object({
          has_more: z.boolean().optional(),
          items: z.array(z.object({ member_id: user, name: member.shape.name })),
        }),
      })
      .safeParse(raw);
    if (!parsed.success) throw new Problem("members");
    const { data } = parsed.data;
    if (data.has_more) throw new Problem("members");
    return data.items.map((m) => ({ id: m.member_id, name: m.name }));
  }
  async post(chat: string, card: Card, uuid: string = randomUUID()) {
    const result = await this.api("/im/v1/messages?receive_id_type=chat_id", "POST", {
      receive_id: chat,
      msg_type: "interactive",
      content: JSON.stringify(interactive(card)),
      uuid,
    });
    return messageId.parse(result).data.message_id;
  }
  async sendTask(t: Task, uuid: string, reminder: boolean, group: string) {
    return this.post(group, taskCard(t, true, reminder), uuid);
  }
  async updateTask(t: Task) {
    if (!t.message) throw new Problem("stale");
    await this.api(`/im/v1/messages/${t.message}`, "PATCH", {
      content: JSON.stringify(interactive(taskCard(t, false, false))),
    });
  }
  async participants(group: string, from: number, to: number, exclude: string) {
    return speakers((path) => this.api(path), group, from, to, exclude);
  }
  async history(from: number, to: number, group: string, exclude?: string) {
    const params = new URLSearchParams({
      container_id_type: "chat",
      container_id: group,
      start_time: String(Math.floor(from / 1000)),
      end_time: String(Math.ceil(to / 1000)),
      sort_type: "ByCreateTimeDesc",
      page_size: "50",
    });
    try {
      const raw = await this.api(`/im/v1/messages?${params}`);
      const data = z.object({ data: z.object({ items: z.array(z.unknown()) }) }).parse(raw);
      const lines: string[] = [];
      for (const item of data.data.items) {
        const r = z
          .object({
            message_id: id.optional(),
            chat_id: id,
            msg_type: z.literal("text"),
            deleted: z.boolean().optional(),
            create_time: z.coerce.number(),
            sender: z.object({ sender_type: z.literal("user") }),
            body: z.object({ content: z.string() }),
          })
          .safeParse(item);
        if (
          !r.success ||
          (exclude && r.data.message_id === exclude) ||
          r.data.chat_id !== group ||
          r.data.deleted ||
          r.data.create_time < from ||
          r.data.create_time > to
        )
          continue;
        try {
          const t = z.object({ text: z.string() }).parse(JSON.parse(r.data.body.content)).text;
          if (t.trim()) lines.push(t.slice(0, 500));
        } catch {
          /* Ignore non-text or malformed history entries. */
        }
        if (lines.length === 40) break;
      }
      if (!lines.length) throw new Problem("history");
      return lines.reverse();
    } catch {
      throw new Problem("history");
    }
  }
  async transcript(token: string) {
    try {
      const r = await this.raw(
        "/minutes/v1/minutes/" +
          id.parse(token) +
          "/transcript?file_format=txt&need_speaker=false&need_timestamp=false",
        "GET",
        undefined,
        await this.access(),
      );
      if (!r.ok || !r.body || r.headers.get("content-type")?.includes("json"))
        throw new Problem("minutes");
      const reader = r.body.getReader(),
        decoder = new TextDecoder();
      let text = "";
      try {
        while (text.length < 8000) {
          const { value, done } = await reader.read();
          if (done) break;
          text += decoder.decode(value, { stream: true });
        }
      } finally {
        await reader.cancel();
      }
      if (!text.trim() || text.trim().startsWith("{")) throw new Problem("minutes");
      return text.slice(0, 8000).match(/[\s\S]{1,500}/g) ?? [];
    } catch {
      throw new Problem("minutes");
    }
  }
}
