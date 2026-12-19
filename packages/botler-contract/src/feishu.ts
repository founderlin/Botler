import { z } from "zod";

const groupId = z.string().regex(/^oc_[\w-]{1,128}$/);
const userId = z.string().regex(/^ou_[\w-]{1,128}$/);
const roomId = z.string().regex(/^omm_[\w-]{1,128}$/);
const eventId = z.string().regex(/^[\w-]{1,512}$/);
const name = z.string().max(512);
const group = z.strictObject({
  kind: z.literal("group"),
  id: groupId,
  name,
  external: z.boolean(),
});
const person = z.strictObject({ kind: z.literal("person"), id: userId, name });
const room = z.strictObject({ kind: z.literal("room"), id: roomId, name });
export const FeishuTargetSchema = z.discriminatedUnion("kind", [group, person, room]);
const day = z.iso.date();
const slot = {
  day,
  start: z.int().min(0).max(1439),
  end: z.int().min(1).max(1440),
};
const event = z.strictObject({
  id: eventId,
  title: z.string().max(4096),
  start: z.int(),
  end: z.int(),
  allDay: z.boolean(),
  free: z.boolean(),
  own: z.boolean(),
  location: z.string().max(2048),
  meeting: z.string().max(2048),
});
const message = z.strictObject({
  id: z.string().max(256),
  sender: z.string().max(256),
  at: z.int(),
  kind: z.string().max(64),
  text: z.string().max(16000),
  deleted: z.boolean(),
});
const paging = { cursor: z.string().min(1).max(4096).optional() };
const search = z.string().trim().min(1).max(100);
const read = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("agenda"), day }),
  z.strictObject({ kind: z.literal("groups"), ...paging }),
  z.strictObject({ kind: z.literal("members"), group: groupId, ...paging }),
  z.strictObject({ kind: z.literal("contacts"), query: search, ...paging }),
  z.strictObject({ kind: z.literal("rooms"), query: search, ...paging }),
  z.strictObject({ kind: z.literal("history"), group: groupId, day, ...paging }),
  z
    .strictObject({ kind: z.literal("availability"), target: z.union([userId, roomId]), ...slot })
    .refine((x) => x.end > x.start),
]);
const title = z.string().trim().min(1).max(200);
const draft = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("send"),
    to: z.union([group, person]),
    text: z.string().trim().min(1).max(3000),
  }),
  z
    .strictObject({
      kind: z.literal("create"),
      title,
      ...slot,
      video: z.boolean(),
      guests: z.array(z.union([person, room])).max(30),
    })
    .refine(
      (x) =>
        x.end > x.start &&
        (!x.video || x.guests.some((g) => g.kind === "person")) &&
        x.guests.filter((g) => g.kind === "room").length <= 1 &&
        new Set(x.guests.map((g) => g.id)).size === x.guests.length,
    ),
  z
    .strictObject({ kind: z.literal("edit"), original: event, title, ...slot })
    .refine((x) => x.end > x.start),
  z.strictObject({ kind: z.literal("cancel"), original: event }),
]);
const result = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("agenda"), events: z.array(event).max(999) }),
  z.strictObject({
    status: z.literal("targets"),
    items: z.array(FeishuTargetSchema).max(100),
    ...paging,
  }),
  z.strictObject({ status: z.literal("history"), messages: z.array(message).max(50), ...paging }),
  z.strictObject({ status: z.literal("availability"), busy: z.boolean() }),
  z.strictObject({ status: z.literal("review"), ticket: z.uuid(), draft, conflict: z.boolean() }),
  z.strictObject({ status: z.literal("done"), receipt: z.string().min(1).max(512) }),
  z.strictObject({
    status: z.enum([
      "stale",
      "denied",
      "offline",
      "failed",
      "partial",
      "unknown",
      "busy",
      "expired",
    ]),
  }),
]);
const account = z.uuid();
export const FeishuMethods = {
  "botler.work.feishuRead": { params: z.strictObject({ account, query: read }), result },
  "botler.work.feishuReview": { params: z.strictObject({ account, draft }), result },
  "botler.work.feishuConfirm": {
    params: z.strictObject({ account, ticket: z.uuid(), confirmed: z.literal(true) }),
    result,
  },
};
export type FeishuTarget = z.infer<typeof FeishuTargetSchema>;
export type FeishuEvent = z.infer<typeof event>;
export type FeishuMessage = z.infer<typeof message>;
export type FeishuQuery = z.infer<typeof read>;
export type FeishuDraft = z.infer<typeof draft>;
export type FeishuResult = z.infer<typeof result>;

export const FeishuScopes = {
  groups: "im:chat:read im:chat.members:read",
  contacts: "contact:user:search",
  history: "im:message:readonly im:message.group_msg:get_as_user",
  send: "im:message im:message.send_as_user",
  availability: "calendar:calendar.free_busy:read",
  rooms: "vc:room:readonly",
  cancel: "calendar:calendar.event:delete",
  minutes: "minutes:minutes.transcript:export",
  calendar:
    "calendar:calendar:read calendar:calendar.event:read calendar:calendar.event:create calendar:calendar.event:update",
};
