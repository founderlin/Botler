import type { CalendarPort } from "@pibot/botler-contract";
import { midnight } from "@pibot/botler-contract";
import { z } from "zod";

type Call = (path: string, method?: "POST" | "PATCH", body?: unknown) => Promise<unknown>;
const identifier = z.string().min(1).max(512);
const primary = z.object({
  calendars: z.array(
    z.object({
      calendar: z.object({ calendar_id: identifier, role: z.string(), type: z.string() }),
      user_id: identifier,
    }),
  ),
});
export const calendarInstant = z
  .object({ date: z.string().optional(), timestamp: z.string().optional() })
  .transform(({ timestamp, date }) => {
    if (date && z.iso.date().safeParse(date).success) return midnight(date);
    if (timestamp && /^\d{1,11}$/.test(timestamp)) return Number(timestamp) * 1000;
    throw Error("invalid_event_time");
  });
const base = z.object({
  event_id: identifier,
  status: z.string().optional(),
  description: z.string().optional(),
  free_busy_status: z.string().optional(),
  start_time: calendarInstant,
  end_time: calendarInstant,
});
// An empty instance view can omit the list. Only accept the exact empty
// shape on a successful response. Never drop malformed events or a next page.
const viewSchema = z.union([
  z.object({ items: z.array(base).max(999), has_more: z.literal(false).optional() }),
  z
    .strictObject({ items: z.null().optional(), has_more: z.literal(false).optional() })
    .transform(() => ({ items: [] as z.infer<typeof base>[] })),
]);
const attendee = z.object({ type: z.string(), user_id: identifier.optional() });
const owned = base.extend({
  summary: z.string(),
  organizer_calendar_id: identifier,
  visibility: z.string(),
  recurrence: z.string().optional(),
  recurring_event_id: z.string().optional(),
  is_exception: z.boolean().optional(),
  has_more_attendee: z.boolean().optional(),
  attendees: z.array(attendee).optional(),
});
const title = "Botler";
const markerText = (marker: string) => title + " " + marker;
// Feishu can wrap a plain-text description in one rich-text paragraph.
function matchesMarker(description: string | undefined, marker: string) {
  const text = markerText(marker);
  return description === text || description === "<p>" + text + "</p>";
}
const encode = encodeURIComponent;
const timestamp = (ms: number) => String(ms / 1000);

export async function primaryCalendar(openId: string, call: Call) {
  const { calendars } = primary.parse(
    await call("calendar/v4/calendars/primary?user_id_type=open_id", "POST", {}),
  );
  const mine = calendars.filter(
    (c) => c.user_id === openId && c.calendar.role === "owner" && c.calendar.type === "primary",
  );
  if (mine.length !== 1 || !mine[0]) throw Error("not_owner");
  return mine[0].calendar.calendar_id;
}
export async function workCalendar(
  account: string,
  openId: string,
  call: Call,
): Promise<CalendarPort> {
  const calendar = await primaryCalendar(openId, call);
  const url = "calendar/v4/calendars/" + encode(calendar) + "/events";
  async function events(day: string) {
    const start = midnight(day);
    const query = new URLSearchParams({
      start_time: timestamp(start),
      end_time: timestamp(start + 86400000),
      user_id_type: "open_id",
    });
    const view = viewSchema.parse(await call(url + "/instance_view?" + query));
    return view.items.filter((e) => e.status !== "cancelled");
  }
  return {
    owner: account,
    calendar,
    async busy(day) {
      const start = midnight(day);
      return (await events(day)).flatMap((e) => {
        if (e.free_busy_status === "free") return [];
        if (e.end_time <= e.start_time) throw Error("invalid_event_range");
        const a = Math.max(0, Math.floor((e.start_time - start) / 60000));
        const b = Math.min(1440, Math.ceil((e.end_time - start) / 60000));
        return b > a ? [{ id: e.event_id, start: a, end: b }] : [];
      });
    },
    async inspect(id, marker) {
      const path = url + "/" + encode(id);
      const { event: e } = z
        .object({ event: owned })
        .parse(await call(path + "?need_attendee=true&user_id_type=open_id"));
      // Even a previously verified ID may have become a meeting in the meantime.
      if (
        e.event_id !== id ||
        e.organizer_calendar_id !== calendar ||
        !matchesMarker(e.description, marker) ||
        e.summary !== title ||
        e.visibility !== "private" ||
        e.status === "cancelled" ||
        e.free_busy_status === "free" ||
        e.recurrence ||
        e.recurring_event_id ||
        e.is_exception ||
        e.has_more_attendee
      )
        return null;
      const guests =
        e.attendees ??
        z
          .object({ items: z.array(attendee), has_more: z.literal(false).optional() })
          .parse(await call(path + "/attendees?user_id_type=open_id")).items;
      if (guests.some((g) => g.type !== "user" || g.user_id !== openId)) return null;
      const day = new Date(e.start_time + 28800000).toISOString().slice(0, 10);
      return {
        day,
        start: (e.start_time - midnight(day)) / 60000,
        end: (e.end_time - midnight(day)) / 60000,
      };
    },
    async find(job) {
      const hits = (await events(job.day)).filter((e) => matchesMarker(e.description, job.marker));
      return hits.length === 1 ? (hits[0]?.event_id ?? null) : null;
    },
    async write(job) {
      const time = (minutes: number) => ({
        timestamp: timestamp(midnight(job.day) + minutes * 60000),
        timezone: "Asia/Shanghai",
      });
      const changes = {
        start_time: time(job.start_min),
        end_time: time(job.end_min),
        need_notification: false,
      };
      const result = job.event_id
        ? await call(url + "/" + encode(job.event_id), "PATCH", changes)
        : await call(url + "?idempotency_key=" + encode(job.id), "POST", {
            ...changes,
            summary: title,
            description: markerText(job.marker),
            visibility: "private",
            free_busy_status: "busy",
            vchat: { vc_type: "no_meeting" },
          });
      const {
        event: { event_id },
      } = z.object({ event: z.object({ event_id: identifier }) }).parse(result);
      if (job.event_id && job.event_id !== event_id) throw Error("event_changed");
      return event_id;
    },
  };
}
