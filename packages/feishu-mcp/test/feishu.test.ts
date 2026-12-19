import { randomUUID } from "node:crypto";
import type { WorkPermission } from "@pibot/botler-contract";
import { midnight } from "@pibot/botler-contract";
import { expect, it, vi } from "vitest";
import type { FeishuIdentity } from "../src/feishu.ts";
import { workCalendar } from "../src/feishu-calendar.ts";
import { FeishuMcp } from "../src/index.ts";

const signal = new AbortController().signal;
const day = "2026-12-17";
const start = midnight(day) / 1000;
const primary = {
  calendars: [
    { calendar: { calendar_id: "mine", type: "primary", role: "owner" }, user_id: "person" },
  ],
};
const event = {
  event_id: "block",
  summary: "Botler",
  description: "Botler unique",
  organizer_calendar_id: "mine",
  visibility: "private",
  start_time: { timestamp: String(start + 36000) },
  end_time: { timestamp: String(start + 39600) },
  attendees: [],
};
const intent = {
  id: randomUUID(),
  work_id: randomUUID(),
  day,
  start_min: 600,
  end_min: 660,
  owner_key: "owner",
  calendar_id: "mine",
  marker: "unique",
  event_id: null,
};

it("reads the paired primary calendar, masks details and clips all-day and cross-midnight busy intervals", async () => {
  const port = await workCalendar("owner", "person", async (path) =>
    path.includes("primary")
      ? primary
      : {
          items: [
            event,
            {
              ...event,
              event_id: "day",
              start_time: { date: day },
              end_time: { date: "2026-12-18" },
            },
            { ...event, event_id: "late", end_time: { timestamp: String(start + 90000) } },
            { ...event, status: "cancelled" },
            { ...event, free_busy_status: "free" },
          ],
        },
  );
  expect(await port.busy(day, signal)).toEqual([
    { id: "block", start: 600, end: 660 },
    { id: "day", start: 0, end: 1440 },
    { id: "late", start: 600, end: 1440 },
  ]);
  expect(await port.find(intent, signal)).toBeNull();
  await expect(workCalendar("owner", "another", async () => primary)).rejects.toThrow();
});
it("accepts an empty view but rejects partial results and malformed or unrecognized responses", async () => {
  let payload: unknown;
  const port = await workCalendar("owner", "person", async (path) =>
    path.includes("primary") ? primary : payload,
  );
  for (payload of [{}, { items: null }, { items: [] }]) {
    expect(await port.busy(day, signal)).toEqual([]);
  }
  for (payload of [
    undefined,
    null,
    { error: "denied" },
    { items: [], has_more: true },
    { items: [{}] },
    { items: "bad" },
  ]) {
    await expect(port.busy(day, signal)).rejects.toThrow();
  }
});
it("recognizes an exact paragraph-wrapped marker without accepting edited text", async () => {
  let description = "<p>Botler unique</p>";
  const port = await workCalendar("owner", "person", async (path) =>
    path.includes("primary") ? primary : { event: { ...event, description } },
  );
  expect(await port.inspect("block", "unique", signal)).toEqual({ day, start: 600, end: 660 });
  description += " changed";
  expect(await port.inspect("block", "unique", signal)).toBeNull();
});
it("does not accept copied, recurring, shared or externally edited calendar events as owned blocks", async () => {
  let extra: Record<string, unknown> = {};
  const port = await workCalendar("owner", "person", async (path) =>
    path.includes("primary") ? primary : { event: { ...event, ...extra } },
  );
  const read = () => port.inspect("block", "unique", signal);
  expect(await read()).toEqual({ day, start: 600, end: 660 });
  for (extra of [
    { event_id: "copy" },
    { summary: "meeting" },
    { description: "other" },
    { organizer_calendar_id: "other" },
    { recurrence: "weekly" },
    { has_more_attendee: true },
    { attendees: [{ type: "user", user_id: "another" }] },
  ])
    expect(await read()).toBeNull();
});
it("uses an idempotency key, sends only generic private data and patches time on the exact ID", async () => {
  const calls: unknown[] = [];
  const port = await workCalendar("owner", "person", async (path, method, body) => {
    if (path.includes("primary")) return primary;
    calls.push({ path, method, body });
    return { event };
  });
  expect(await port.write(intent, signal)).toBe("block");
  expect(await port.write({ ...intent, event_id: "block" }, signal)).toBe("block");
  expect(calls[0]).toMatchObject({
    path: expect.stringContaining("idempotency_key=" + intent.id),
    method: "POST",
    body: { summary: "Botler", visibility: "private", need_notification: false },
  });
  expect(JSON.stringify(calls)).not.toContain(intent.work_id);
  expect(calls[1]).toEqual({
    path: "calendar/v4/calendars/mine/events/block",
    method: "PATCH",
    body: {
      start_time: { ...event.start_time, timezone: "Asia/Shanghai" },
      end_time: { ...event.end_time, timezone: "Asia/Shanghai" },
      need_notification: false,
    },
  });
});
function fixture() {
  const relay: FeishuIdentity = {};
  let active = true;
  relay.port = {
    identity: async () => ({ openId: "person", appId: "app", appSecret: "stub", account: "owner" }),
    active: () => active,
  };
  const audit = vi.fn();
  const open = vi.fn(async () => {});
  const changed = vi.fn();
  const fetchImpl = vi.fn<typeof fetch>();
  const work = new FeishuMcp(relay, fetchImpl, open, audit, changed);
  async function connect(openId = "person", permission: WorkPermission = "minutes") {
    fetchImpl
      .mockResolvedValueOnce(
        Response.json({
          verification_uri_complete: "https://accounts.feishu.cn/authorize",
          device_code: "code",
          expires_in: 10,
          interval: 1,
        }),
      )
      .mockResolvedValueOnce(Response.json({ access_token: "fixture", expires_in: 7200 }))
      .mockResolvedValueOnce(Response.json({ code: 0, data: { open_id: openId } }));
    if (permission === "calendar")
      fetchImpl.mockResolvedValueOnce(Response.json({ code: 0, data: primary }));
    expect(work.access(permission, "connect").status).toBe("connecting");
    await vi.waitFor(() => expect(changed).toHaveBeenCalled(), { timeout: 4000 });
  }
  return {
    work,
    open,
    fetchImpl,
    audit,
    connect,
    revoke: () => {
      active = false;
    },
  };
}
it("refuses a different person and never puts app credentials in the browser or audit", async () => {
  const { work, connect, open, audit, fetchImpl } = fixture();
  await connect("stranger");
  expect(work.status("minutes")).toBe("denied");
  expect(JSON.stringify([open.mock.calls, audit.mock.calls])).not.toContain("stub");
  expect(await work.transcript("obcntest000000", signal)).toEqual({ status: "denied" });
  expect(fetchImpl).toHaveBeenCalledTimes(3);
});
it("only reads one selected transcript and stops on account change", async () => {
  const { work, connect, fetchImpl, revoke } = fixture();
  await connect();
  const authorization = new URLSearchParams(String(fetchImpl.mock.calls[0]?.[1]?.body));
  expect(authorization.get("scope")).toBe("minutes:minutes.transcript:export");
  const source = "https://demo.feishu.cn/minutes/obcnexample123456?unused=ignored";
  expect(work.status("minutes")).toBe("connected");
  expect(work.status("calendar")).toBe("offline");
  expect((await work.transcript("https://other.invalid/minutes/abcdef123456", signal)).status).toBe(
    "invalid",
  );
  expect(fetchImpl).toHaveBeenCalledTimes(3);
  fetchImpl
    .mockResolvedValueOnce(Response.json({ code: 2091003 }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ code: 2091005 }, { status: 403 }))
    .mockResolvedValueOnce(new Response("  chosen text "));
  expect((await work.transcript(source, signal)).status).toBe("notReady");
  expect((await work.transcript(source, signal)).status).toBe("denied");
  expect(await work.transcript(source, signal)).toEqual({
    status: "connected",
    body: "chosen text",
  });
  expect(String(fetchImpl.mock.calls.at(-1)?.[0])).not.toContain("unused");
  revoke();
  expect((await work.transcript(source, signal)).status).toBe("unpaired");
  expect(fetchImpl).toHaveBeenCalledTimes(6);
});
it("aborts a pending export when access is withdrawn and rejects later reads", async () => {
  const { work, connect, fetchImpl } = fixture();
  await connect();
  let request: AbortSignal | null | undefined;
  fetchImpl.mockImplementationOnce(async (_, init) => {
    request = init?.signal;
    return new Response("private");
  });
  const loading = work.transcript("obcnexample123456", signal);
  work.access("minutes", "disconnect");
  expect(request?.aborted).toBe(true);
  expect((await loading).body).toBeUndefined();
  expect((await work.transcript("obcnexample123456", signal)).status).toBe("offline");
  expect(fetchImpl).toHaveBeenCalledTimes(4);
});
it("verifies calendar scope and owner before reading or writing and cuts off an acquired port on disconnect", async () => {
  const { work, connect, fetchImpl, audit } = fixture();
  await connect("person", "calendar");
  const authorization = new URLSearchParams(String(fetchImpl.mock.calls[0]?.[1]?.body));
  expect(authorization.get("scope")?.split(" ")).toEqual([
    "calendar:calendar:read",
    "calendar:calendar.event:read",
    "calendar:calendar.event:create",
    "calendar:calendar.event:update",
  ]);
  expect(work.status("calendar")).toBe("connected");
  expect(work.status("minutes")).toBe("offline");
  fetchImpl
    .mockResolvedValueOnce(Response.json({ code: 0, data: primary }))
    .mockResolvedValueOnce(Response.json({ code: 0, data: { items: [event] } }))
    .mockResolvedValueOnce(Response.json({ code: 0, data: { event } }))
    .mockResolvedValueOnce(Response.json({ code: 0, data: { event } }));
  const port = await work.calendar(signal);
  expect(await port.busy(day, signal)).toEqual([{ id: "block", start: 600, end: 660 }]);
  const receipt = await port.write(intent, signal);
  expect(await port.inspect(receipt, intent.marker, signal)).toEqual({ day, start: 600, end: 660 });
  expect(audit).toHaveBeenCalledWith("create");
  const count = fetchImpl.mock.calls.length;
  work.access("calendar", "disconnect");
  await expect(port.write(intent, signal)).rejects.toThrow();
  expect(fetchImpl).toHaveBeenCalledTimes(count);
});
it("sends with the paired user token only and keeps permission failures separate from identity", async () => {
  const { work, connect, fetchImpl, audit } = fixture();
  await connect("person", "send");
  const scope = new URLSearchParams(String(fetchImpl.mock.calls[0]?.[1]?.body)).get("scope");
  expect(scope).toBe("im:message im:message.send_as_user");
  expect(work.status("history")).toBe("offline");
  const draft = {
    kind: "send",
    to: { kind: "group", id: "oc_test", name: "Group", external: true },
    text: "private message",
  } as const;
  const preview = await work.review("owner", draft, signal);
  if (preview.status !== "review") throw Error(preview.status);
  expect(fetchImpl).toHaveBeenCalledTimes(3);
  fetchImpl.mockResolvedValueOnce(Response.json({ code: 230027, msg: "denied" }, { status: 403 }));
  expect(await work.desk.confirm("owner", preview.ticket, signal)).toEqual({ status: "denied" });
  expect(fetchImpl).toHaveBeenCalledTimes(4);
  expect(fetchImpl.mock.calls[3]?.[0]).toBe(
    "https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id",
  );
  expect(fetchImpl.mock.calls[3]?.[1]?.headers).toMatchObject({ Authorization: "Bearer fixture" });
  expect(work.status("send")).toBe("connected");
  expect(JSON.stringify(audit.mock.calls)).not.toMatch(/private message|fixture|oc_test/);
  work.stop();
});
it("drops a pending message when the paired account is revoked", async () => {
  const { work, connect, fetchImpl, revoke } = fixture();
  await connect("person", "send");
  const preview = await work.review(
    "owner",
    { kind: "send", to: { kind: "person", id: "ou_test", name: "Other" }, text: "private" },
    signal,
  );
  if (preview.status !== "review") throw Error(preview.status);
  revoke();
  expect(await work.desk.confirm("owner", preview.ticket, signal)).toEqual({ status: "stale" });
  expect(fetchImpl).toHaveBeenCalledTimes(3);
  expect(work.status("send")).toBe("unpaired");
  work.stop();
});

it("separates user tools from tenant history, grants and write confirmation", async () => {
  const { work, fetchImpl } = fixture();
  const tools = work.userModule("owner").tools;
  expect(tools).toHaveLength(12);
  expect(tools.filter((t) => t.operation === "confirm_write")).toHaveLength(4);
  expect(tools.map((t) => t.name)).not.toContain("feishu_bot_group_history");
  expect(await work.read("owner", { kind: "agenda", day }, signal)).toEqual({ status: "offline" });
  expect(
    await work.invoke(
      "owner",
      "feishu_minutes_transcript",
      { source: "obcnexample123456" },
      signal,
    ),
  ).toEqual({ status: "denied" });
  await expect(
    work.invoke("owner", "feishu_groups_list", { account: "another" }, signal),
  ).rejects.toThrow();
  expect(fetchImpl).not.toHaveBeenCalled();
});
it("reads only a paired, granted user through MCP and rechecks after revocation", async () => {
  const { work, fetchImpl, connect, revoke } = fixture();
  await connect("person", "groups");
  fetchImpl.mockResolvedValueOnce(
    Response.json({
      code: 0,
      data: { items: [{ chat_id: "oc_example", name: "Group", external: false }], has_more: false },
    }),
  );
  expect(await work.read("another", { kind: "groups" }, signal)).toEqual({ status: "offline" });
  expect(await work.read("owner", { kind: "groups" }, signal)).toMatchObject({
    status: "targets",
    items: [{ name: "Group", id: "oc_example" }],
  });
  revoke();
  expect(await work.read("owner", { kind: "groups" }, signal)).toEqual({ status: "offline" });
  expect(fetchImpl).toHaveBeenCalledTimes(4);
});

it("requests one device challenge, isolates partial grants and disconnects independently", async () => {
  const { work, open, fetchImpl } = fixture();
  fetchImpl
    .mockResolvedValueOnce(
      Response.json({
        verification_uri_complete: "https://accounts.feishu.cn/authorize",
        device_code: "code",
        expires_in: 10,
        interval: 1,
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        access_token: "fixture",
        expires_in: 7200,
        scope: "im:chat:read im:chat.members:read im:message:readonly contact:user:search",
      }),
    )
    .mockResolvedValueOnce(Response.json({ code: 0, data: { open_id: "person" } }));
  const selected = ["groups", "contacts", "history", "groups"] as WorkPermission[];
  work.accessMany(selected, "connect");
  work.accessMany(selected, "connect");
  await vi.waitFor(() => expect(work.status("contacts")).toBe("connected"), { timeout: 4000 });
  expect(open).toHaveBeenCalledTimes(1);
  expect(fetchImpl).toHaveBeenCalledTimes(3);
  expect(new URLSearchParams(String(fetchImpl.mock.calls[0]?.[1]?.body)).get("scope")).toBe(
    "im:chat:read im:chat.members:read contact:user:search im:message:readonly im:message.group_msg:get_as_user",
  );
  expect(work.status("history")).toBe("denied");
  expect(work.status("groups")).toBe("connected");
  const previous = work.grant("contacts");
  work.accessMany(["groups"], "disconnect");
  expect(work.grant("groups")).toBeUndefined();
  expect(work.grant("contacts")).toEqual(previous);
  work.stop();
});
it("cancels a grouped challenge without issuing a token", async () => {
  const { work, open, fetchImpl } = fixture();
  fetchImpl.mockResolvedValueOnce(
    Response.json({
      verification_uri_complete: "https://accounts.feishu.cn/authorize",
      device_code: "code",
      expires_in: 10,
      interval: 1,
    }),
  );
  work.accessMany(["groups", "history"], "connect");
  await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
  work.accessMany(["groups", "history"], "disconnect");
  expect(work.status("history")).toBe("offline");
  expect(work.status("groups")).toBe("offline");
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  work.stop();
});
