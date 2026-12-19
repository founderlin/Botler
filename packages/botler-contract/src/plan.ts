import { z } from "zod";

const id = z.uuid();
const day = z.iso.date();
const interval = { start: z.int().min(0).max(1439), end: z.int().min(1).max(1440) };
export const WindowSchema = z
  .strictObject({ ...interval, busy: z.boolean() })
  .refine((x) => x.end > x.start);
export const WindowsSchema = z.array(WindowSchema).max(48);
const duration = z.int().min(1).max(720);
const query = { day, demo: z.boolean() };
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const position = z.strictObject(interval);
const block = position.extend({
  day,
  mode: z.enum(["manual", "calendar"]),
  eventId: z.string().nullable(),
});
const entry = z.strictObject({
  id,
  minutes: duration,
  block: block.nullable(),
  pending: position.extend({ day }).nullable(),
  proposed: position.nullable(),
  latest: z.int().nullable(),
  reason: z.enum([
    "ready",
    "transfer",
    "conflict",
    "booked",
    "missing",
    "past",
    "waiting",
    "unknown",
    "short",
    "closed",
  ]),
});
const access = z.enum([
  "connecting",
  "unpaired",
  "offline",
  "connected",
  "expired",
  "denied",
  "unsupported",
  "notReady",
  "missing",
  "busy",
  "failed",
  "invalid",
]);
const model = z.strictObject({
  ...query,
  revision: z.int().nonnegative(),
  windows: WindowsSchema,
  calendar: z.boolean(),
  busy: z.array(position),
  entries: z.array(entry),
  fingerprint,
  limited: z.boolean(),
});
const request = { ...query, calendar: z.boolean() };
const result = z.strictObject({
  status: z.enum([
    "ok",
    "stale",
    "conflict",
    "unknown",
    "forbidden",
    "failed",
    "offline",
    "invalid",
    "duplicate",
    "missing",
  ]),
  eventId: z.string().optional(),
});
const booking = z.strictObject({
  ...request,
  id,
  operationId: id,
  action: z.enum(["reserve", "cancel", "verify"]),
  fingerprint,
  confirmed: z.literal(true),
});
const permission = z.enum([
  "minutes",
  "calendar",
  "groups",
  "contacts",
  "history",
  "send",
  "availability",
  "rooms",
  "cancel",
]);
export const PlanMethods = {
  "botler.work.day": { params: z.strictObject(request), result: model },
  "botler.work.windows": {
    params: z.strictObject({ ...query, revision: z.int().nonnegative(), windows: WindowsSchema }),
    result,
  },
  "botler.work.estimate": {
    params: z.strictObject({ id, demo: z.boolean(), minutes: duration, previous: duration }),
    result,
  },
  "botler.work.book": { params: booking, result },
  "botler.work.feishuAccess": {
    params: z.strictObject({
      permissions: z.array(permission).min(1).max(permission.options.length),
      action: z.enum(["status", "connect", "disconnect"]),
    }),
    result: z
      .array(
        z.strictObject({
          permission,
          status: access,
          account: id.optional(),
          name: z.string().max(256).optional(),
        }),
      )
      .min(1)
      .max(permission.options.length),
  },
  "botler.work.access": {
    params: z.strictObject({ permission, action: z.enum(["status", "connect", "disconnect"]) }),
    result: z.strictObject({
      status: access,
      account: id.optional(),
      name: z.string().max(256).optional(),
    }),
  },
  "botler.work.transcript": {
    params: z.strictObject({
      source: z.string().trim().min(1).max(1024),
      confirmed: z.literal(true),
    }),
    result: z.strictObject({ status: access, body: z.string().max(500000).optional() }),
  },
};
export type WorkWindow = z.infer<typeof WindowSchema>;
export type PlanDay = z.infer<typeof model>;
export type PlanEntry = z.infer<typeof entry>;
export type PlanBooking = z.infer<typeof booking>;
export type PlanResult = z.infer<typeof result>;
export type WorkAccess = z.infer<typeof access>;
export type WorkPermission = z.infer<typeof permission>;
