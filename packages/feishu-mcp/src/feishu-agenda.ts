import type { FeishuDraft, FeishuEvent, FeishuResult } from "@pibot/botler-contract";
import { midnight } from "@pibot/botler-contract";
import { z } from "zod";
import { calendarInstant, primaryCalendar } from "./feishu-calendar.ts";
import type { Session } from "./feishu-read.ts";

export type Appointment = Exclude<FeishuDraft, { kind: "send" }>;
const id = z.string().regex(/^[\w-]{1,512}$/);
const instant = z.object({ date: z.string().optional(), timestamp: z.string().optional() });
const record = z.object({
  event_id: id,
  summary: z.string().max(4096).optional(),
  status: z.string().optional(),
  organizer_calendar_id: z.string().optional(),
  start_time: instant,
  end_time: instant,
  free_busy_status: z.string().optional(),
  location: z.object({ name: z.string().max(2048).optional() }).nullish(),
  vchat: z.object({ meeting_url: z.string().max(2048).optional() }).nullish(),
  recurrence: z.string().optional(),
  recurring_event_id: z.string().optional(),
  is_exception: z.boolean().optional(),
});
function event(raw: z.infer<typeof record>, calendar: string): FeishuEvent {
  const start = calendarInstant.parse(raw.start_time);
  const end = calendarInstant.parse(raw.end_time);
  if (end <= start) throw Error("invalid_range");
  const allDay = !!raw.start_time.date;
  return {
    id: raw.event_id,
    title: raw.summary ?? "",
    start,
    end,
    allDay,
    free: raw.free_busy_status === "free",
    location: raw.location?.name ?? "",
    meeting: raw.vchat?.meeting_url ?? "",
    // Never change recurring series, planner reservations or somebody else's meeting.
    own:
      raw.organizer_calendar_id === calendar &&
      raw.summary !== "Botler" &&
      !allDay &&
      !raw.recurrence &&
      !raw.recurring_event_id &&
      !raw.is_exception &&
      raw.event_id.endsWith("_0"),
  };
}
export async function mine(s: Session) {
  const calendar = await primaryCalendar(s.openId, (path, method, body) =>
    s.call("primary", path, method, body),
  );
  const url = "calendar/v4/calendars/" + encodeURIComponent(calendar) + "/events";
  async function list(day: string) {
    const start = midnight(day) / 1000;
    const params = new URLSearchParams({
      start_time: String(start),
      end_time: String(start + 86400),
      user_id_type: "open_id",
    });
    const view = z
      .union([
        z.object({ items: z.array(record).max(999), has_more: z.literal(false).optional() }),
        z.strictObject({ items: z.null().optional(), has_more: z.literal(false).optional() }),
      ])
      .parse(await s.call("agenda", url + "/instance_view?" + params));
    return (view.items ?? [])
      .filter((e) => e.status !== "cancelled")
      .map((e) => event(e, calendar))
      .sort((a, b) => a.start - b.start);
  }
  async function inspect(d: Appointment) {
    if (d.kind !== "create") {
      const original = d.original;
      if (!original.own) return;
      const { event: raw } = z
        .object({ event: record })
        .parse(await s.call("inspect_event", url + "/" + encodeURIComponent(original.id)));
      const current = event(raw, calendar);
      if (
        raw.status === "cancelled" ||
        !current.own ||
        current.id !== original.id ||
        current.title !== original.title ||
        current.start !== original.start ||
        current.end !== original.end
      )
        return;
      if (d.kind === "cancel") return { calendar, conflict: false };
    }
    const start = midnight(d.day) + d.start * 60000;
    const end = midnight(d.day) + d.end * 60000;
    if (start <= Date.now() || d.title === "Botler") return;
    const conflict = (await list(d.day)).some(
      (e) =>
        !e.free && e.start < end && e.end > start && (d.kind !== "edit" || e.id !== d.original.id),
    );
    return { calendar, conflict };
  }
  return { url, list, inspect };
}

export async function applyAppointment(
  s: Session,
  url: string,
  d: Appointment,
  ticket: string,
): Promise<FeishuResult> {
  if (d.kind === "cancel") {
    await s.call("cancel_event", url + "/" + encodeURIComponent(d.original.id), "DELETE");
    return { status: "done", receipt: d.original.id };
  }
  const time = (min: number) => ({
    timestamp: String(midnight(d.day) / 1000 + min * 60),
    timezone: "Asia/Shanghai",
  });
  const fields = { summary: d.title, start_time: time(d.start), end_time: time(d.end) };
  const result =
    d.kind === "edit"
      ? await s.call("edit_event", url + "/" + encodeURIComponent(d.original.id), "PATCH", {
          ...fields,
          need_notification: true,
        })
      : await s.call("create_event", url + "?idempotency_key=" + ticket, "POST", {
          ...fields,
          need_notification: false,
          free_busy_status: "busy",
          visibility: d.guests.length ? "default" : "private",
          vchat: { vc_type: d.video ? "vc" : "no_meeting" },
        });
  const {
    event: { event_id: receipt },
  } = z.object({ event: z.object({ event_id: id }) }).parse(result);
  if (d.kind === "edit" && receipt !== d.original.id) return { status: "unknown" };
  if (d.kind === "create" && d.guests.length) {
    // These are two independent remote writes. A failed invitation must not cause a second event.
    try {
      const added = await s.call(
        "invite",
        url + "/" + encodeURIComponent(receipt) + "/attendees?user_id_type=open_id",
        "POST",
        {
          attendees: d.guests.map((t) =>
            t.kind === "person"
              ? { type: "user", user_id: t.id }
              : { type: "resource", room_id: t.id },
          ),
          need_notification: true,
        },
      );
      const { attendees } = z
        .object({
          attendees: z.array(
            z.object({
              user_id: z.string().optional(),
              room_id: z.string().optional(),
              rsvp_status: z.string().optional(),
            }),
          ),
        })
        .parse(added);
      if (
        d.guests.some(
          (t) =>
            !attendees.some(
              (a) => (a.user_id === t.id || a.room_id === t.id) && a.rsvp_status !== "decline",
            ),
        )
      )
        return { status: "partial" };
    } catch {
      return { status: "partial" };
    }
  }
  return { status: "done", receipt };
}
