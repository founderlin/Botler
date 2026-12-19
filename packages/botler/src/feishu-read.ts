import {
  type FeishuQuery,
  type FeishuResult,
  FeishuTargetSchema,
  type WorkPermission,
} from "@pibot/botler-contract";
import { z } from "zod";
import { midnight } from "./planner.ts";

export type Session = {
  authorization: AbortSignal;
  openId: string;
  call(action: string, path: string, method?: string, body?: unknown): Promise<unknown>;
};
type DirectoryQuery = Exclude<FeishuQuery, { kind: "agenda" | "availability" }>;
export function readPermission(q: FeishuQuery): WorkPermission {
  if (q.kind === "members") return "groups";
  if (q.kind === "agenda") return "calendar";
  return q.kind;
}
const page = z.object({
  page_token: z.string().max(4096).nullish(),
  has_more: z.boolean().optional(),
});
function next(data: z.infer<typeof page>) {
  if (data.has_more && !data.page_token) throw Error("incomplete_page");
  return data.has_more !== false && data.page_token ? { cursor: data.page_token } : {};
}
const group = z.object({
  chat_id: z.string(),
  name: z.string().nullish(),
  external: z.boolean().optional(),
});
const contact = z.object({ open_id: z.string(), name: z.string().nullish() });
const member = z.object({ member_id: z.string(), name: z.string().nullish() });
const room = z.object({
  room_id: z.string(),
  name: z.string(),
  path: z.array(z.string()).optional(),
});
const message = z.object({
  message_id: z.string().min(1).max(256),
  msg_type: z.string().max(64),
  create_time: z.string().regex(/^\d{10,14}$/),
  sender: z.object({ id: z.string().max(256) }).nullish(),
  deleted: z.boolean().optional(),
  body: z.object({ content: z.string() }).nullish(),
});
const post = z.object({
  title: z.string().optional(),
  content: z.array(
    z.array(
      z.object({
        text: z.string().optional(),
        user_name: z.string().optional(),
      }),
    ),
  ),
});
function messageText(m: z.infer<typeof message>) {
  if (m.deleted || !m.body || !["text", "post"].includes(m.msg_type)) return "";
  try {
    const body: unknown = JSON.parse(m.body.content);
    if (m.msg_type === "text")
      return z.object({ text: z.string() }).parse(body).text.slice(0, 16000);
    const { title, content } = post.parse(body);
    return [title, ...content.map((line) => line.map((n) => n.text ?? n.user_name ?? "").join(""))]
      .filter(Boolean)
      .join("\n")
      .slice(0, 16000);
  } catch {
    // Unknown rich text is shown by type. Never render raw cards, JSON or HTML.
    return "";
  }
}
export async function directory(s: Session, q: DirectoryQuery): Promise<FeishuResult> {
  const paging = { page_size: "50", ...(q.cursor ? { page_token: q.cursor } : {}) };
  const params = new URLSearchParams(paging);
  const target = (
    kind: "person" | "group" | "room",
    id: string,
    name?: string | null,
    external?: boolean,
  ) =>
    FeishuTargetSchema.parse({
      kind,
      id,
      name: name ?? "",
      ...(kind === "group" ? { external: external ?? false } : {}),
    });
  switch (q.kind) {
    case "groups": {
      const data = page
        .extend({ items: z.array(group).max(50).nullish() })
        .parse(await s.call("group_list", "im/v1/chats?" + params));
      return {
        status: "targets",
        items: (data.items ?? []).map((g) => target("group", g.chat_id, g.name, g.external)),
        ...next(data),
      };
    }
    case "members": {
      params.set("member_id_type", "open_id");
      const data = page
        .extend({ items: z.array(member).max(50).nullish() })
        .parse(
          await s.call(
            "group_members",
            "im/v1/chats/" + encodeURIComponent(q.group) + "/members?" + params,
          ),
        );
      return {
        status: "targets",
        items: (data.items ?? []).map((p) => target("person", p.member_id, p.name)),
        ...next(data),
      };
    }
    case "contacts": {
      params.set("query", q.query);
      const data = page
        .extend({ users: z.array(contact).max(50).nullish() })
        .parse(await s.call("contact_search", "search/v1/user?" + params));
      return {
        status: "targets",
        items: (data.users ?? []).map((p) => target("person", p.open_id, p.name)),
        ...next(data),
      };
    }
    case "rooms": {
      const data = page.extend({ rooms: z.array(room).max(50).nullish() }).parse(
        await s.call("room_search", "vc/v1/rooms/search", "POST", {
          ...paging,
          page_size: 50,
          keyword: q.query,
        }),
      );
      return {
        status: "targets",
        items: (data.rooms ?? []).map((p) =>
          target("room", p.room_id, [...(p.path ?? []), p.name].join(" / ")),
        ),
        ...next(data),
      };
    }
    case "history": {
      const start = midnight(q.day) / 1000;
      params.set("container_id_type", "chat");
      params.set("container_id", q.group);
      params.set("start_time", String(start));
      params.set("end_time", String(start + 86400));
      params.set("sort_type", "ByCreateTimeDesc");
      const data = page
        .extend({ items: z.array(message).max(50).nullish() })
        .parse(await s.call("group_history", "im/v1/messages?" + params));
      return {
        status: "history",
        messages: (data.items ?? []).map((m) => ({
          id: m.message_id,
          at: Number(m.create_time),
          sender: m.sender?.id ?? "",
          kind: m.msg_type,
          deleted: m.deleted ?? false,
          text: messageText(m),
        })),
        ...next(data),
      };
    }
  }
}

export async function availability(
  s: Session,
  q: Extract<FeishuQuery, { kind: "availability" }>,
): Promise<FeishuResult> {
  const at = (min: number) => new Date(midnight(q.day) + min * 60000).toISOString();
  const data = z
    .object({ freebusy_list: z.array(z.object({ start_time: z.string(), end_time: z.string() })) })
    .parse(
      await s.call("free_busy", "calendar/v4/freebusy/list?user_id_type=open_id", "POST", {
        time_min: at(q.start),
        time_max: at(q.end),
        only_busy: true,
        ...(q.target.startsWith("omm_") ? { room_id: q.target } : { user_id: q.target }),
      }),
    );
  return { status: "availability", busy: data.freebusy_list.length > 0 };
}
