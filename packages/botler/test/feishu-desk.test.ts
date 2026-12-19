import { randomUUID } from "node:crypto";
import { type FeishuDraft, FeishuMethods } from "@pibot/botler-contract";
import { describe, expect, it, vi } from "vitest";
import { FeishuDesk, FeishuRejected } from "../src/feishu-desk.ts";
import type { Session } from "../src/feishu-read.ts";
import { midnight } from "../src/planner.ts";

const owner = randomUUID();
const signal = new AbortController().signal;
const person = { kind: "person", name: "Teammate", id: "ou_other" } as const;
const room = { kind: "room", name: "Studio", id: "omm_test" } as const;
const group = { kind: "group", name: "Design", id: "oc_team", external: true } as const;
const day = "2090-03-12";
const event = {
  event_id: "abc_0",
  summary: "Design review",
  organizer_calendar_id: "mine",
  start_time: { timestamp: String(midnight(day) / 1000 + 36000) },
  end_time: { timestamp: String(midnight(day) / 1000 + 39600) },
};
const create = {
  kind: "create",
  day,
  start: 600,
  end: 660,
  title: "Review",
  guests: [person, room],
  video: true,
} as const;
function fixture() {
  const control = new AbortController();
  const audit = vi.fn();
  let blocked = "";
  const call = vi.fn<Session["call"]>(async (action) => {
    if (action === "primary")
      return {
        calendars: [
          { user_id: "ou_me", calendar: { role: "owner", type: "primary", calendar_id: "mine" } },
        ],
      };
    if (action === "agenda") return { items: [event] };
    if (action === "inspect_event" || action === "edit_event" || action === "create_event")
      return { event };
    if (action === "invite") return { attendees: [{ user_id: person.id }, { room_id: room.id }] };
    if (action.startsWith("send_")) return { message_id: "om_sent" };
    if (action === "cancel_event") return {};
    throw Error("unexpected_request");
  });
  const desk = new FeishuDesk(
    (p, id) =>
      id === owner && p !== blocked && !control.signal.aborted
        ? { openId: "ou_me", authorization: control.signal, call }
        : undefined,
    audit,
  );
  async function preview(input: unknown) {
    const { draft } = FeishuMethods["botler.work.feishuReview"].params.parse({
      account: owner,
      draft: input,
    });
    const result = await desk.review(owner, draft, signal);
    if (result.status !== "review") throw Error(result.status);
    return result;
  }
  async function original() {
    const list = await desk.read(owner, { kind: "agenda", day }, signal);
    if (list.status !== "agenda" || !list.events[0]) throw Error("agenda");
    return list.events[0];
  }
  return {
    desk,
    preview,
    call,
    audit,
    control,
    original,
    block: (p: string) => {
      blocked = p;
    },
  };
}
describe("personal Feishu workspace", () => {
  it("keeps grants separate and scopes history to the requested group and Shanghai day", async () => {
    const { desk, call, block } = fixture();
    const query = { kind: "history", group: group.id, day, cursor: "a +/=" } as const;
    block("history");
    expect(await desk.read(owner, query, signal)).toEqual({ status: "offline" });
    block("send");
    expect(await desk.read(randomUUID(), query, signal)).toEqual({ status: "offline" });
    expect(call).not.toHaveBeenCalled();
    const m = {
      message_id: "om_1",
      msg_type: "text",
      create_time: String(midnight(day)),
      sender: { id: "ou_other" },
      body: { content: JSON.stringify({ text: "hello" }) },
    };
    call.mockResolvedValueOnce({
      items: [
        m,
        { ...m, message_id: "om_2", deleted: true },
        {
          ...m,
          message_id: "om_3",
          msg_type: "post",
          body: { content: JSON.stringify({ title: "Title", content: [[{ text: "Hi" }]] }) },
        },
        { ...m, message_id: "om_4", msg_type: "image" },
      ],
      has_more: true,
      page_token: "next",
    });
    const result = await desk.read(owner, query, signal);
    expect(result).toMatchObject({
      status: "history",
      cursor: "next",
      messages: [
        { text: "hello" },
        { deleted: true, text: "" },
        { text: "Title\nHi" },
        { text: "", kind: "image" },
      ],
    });
    const url = new URL("https://test.invalid/" + call.mock.calls[0]?.[1]);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      page_token: "a +/=",
      container_id: group.id,
      start_time: String(midnight(day) / 1000),
      end_time: String(midnight(day) / 1000 + 86400),
    });
  });
  it("normalizes groups, people and rooms, rejects a partial page and reports busy intervals", async () => {
    const { desk, call } = fixture();
    for (const [query, data, target] of [
      [
        { kind: "groups" },
        { items: [{ chat_id: group.id, name: group.name, external: true }] },
        group,
      ],
      [
        { kind: "contacts", query: "test" },
        { users: [{ open_id: person.id, name: person.name }] },
        person,
      ],
      [
        { kind: "members", group: group.id },
        { items: [{ member_id: person.id, name: person.name }] },
        person,
      ],
      [{ kind: "rooms", query: "test" }, { rooms: [{ room_id: room.id, name: room.name }] }, room],
    ] as const) {
      call.mockResolvedValueOnce(data);
      expect(await desk.read(owner, query, signal)).toMatchObject({
        status: "targets",
        items: [target],
      });
    }
    call.mockResolvedValueOnce({ has_more: true, items: [] });
    expect(await desk.read(owner, { kind: "groups" }, signal)).toEqual({ status: "failed" });
    call.mockResolvedValueOnce({ freebusy_list: [{ start_time: "10", end_time: "11" }] });
    expect(
      await desk.read(
        owner,
        { kind: "availability", target: room.id, day, start: 600, end: 660 },
        signal,
      ),
    ).toEqual({ status: "availability", busy: true });
    expect(call.mock.calls.at(-1)?.[3]).toMatchObject({ room_id: room.id, only_busy: true });
  });
  for (const to of [person, group]) {
    it("only sends once to the reviewed " + to.kind + " and never audits the body", async () => {
      const { desk, preview, call, audit } = fixture();
      const { ticket } = await preview({ kind: "send", to, text: "private text" });
      expect(call).not.toHaveBeenCalled();
      expect((await desk.confirm(randomUUID(), ticket, signal)).status).toBe("stale");
      const send = () => desk.confirm(owner, ticket, signal);
      const results = await Promise.all([send(), send()]);
      expect(results.map((r) => r.status)).toEqual(["done", "busy"]);
      expect((await send()).status).toBe("stale");
      expect(call).toHaveBeenCalledTimes(1);
      expect(call).toHaveBeenCalledWith(
        "send_" + to.kind,
        "im/v1/messages?receive_id_type=" + (to.kind === "person" ? "open_id" : "chat_id"),
        "POST",
        {
          receive_id: to.id,
          uuid: ticket,
          content: JSON.stringify({ text: "private text" }),
          msg_type: "text",
        },
      );
      expect(JSON.stringify(audit.mock.calls)).not.toContain("private text");
    });
  }
  it("invalidates old previews on replacement, expiry and disconnect", async () => {
    const { desk, preview, control, call } = fixture();
    const draft = { kind: "send", to: person, text: "x" };
    const old = await preview(draft);
    const current = await preview(draft);
    expect((await desk.confirm(owner, old.ticket, signal)).status).toBe("stale");
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 120001);
    try {
      expect((await desk.confirm(owner, current.ticket, signal)).status).toBe("stale");
    } finally {
      clock.mockRestore();
    }
    const revoked = await preview(draft);
    control.abort();
    expect((await desk.confirm(owner, revoked.ticket, signal)).status).toBe("stale");
    expect(call).not.toHaveBeenCalled();
  });
  it("distinguishes denied and uncertain sends without retries", async () => {
    const { desk, preview, call } = fixture();
    for (const [error, status] of [
      [new FeishuRejected("denied"), "denied"],
      [Error("lost receipt"), "unknown"],
    ] as const) {
      const { ticket } = await preview({ kind: "send", to: group, text: "x" });
      call.mockRejectedValueOnce(error);
      expect((await desk.confirm(owner, ticket, signal)).status).toBe(status);
    }
    expect(call).toHaveBeenCalledTimes(2);
  });
  it("checks conflicts and creates a single video event before inviting guests and a room", async () => {
    const { desk, call, preview } = fixture();
    const review = await preview(create);
    expect(review.conflict).toBe(true);
    expect(call.mock.calls.map((c) => c[0])).toEqual(["primary", "agenda"]);
    expect(await desk.confirm(owner, review.ticket, signal)).toEqual({
      status: "done",
      receipt: event.event_id,
    });
    expect(call.mock.calls.at(-2)).toMatchObject([
      "create_event",
      expect.stringContaining(review.ticket),
      "POST",
      {
        vchat: { vc_type: "vc" },
        start_time: event.start_time,
        summary: create.title,
      },
    ]);
    expect(call.mock.calls.at(-1)?.[3]).toEqual({
      attendees: [
        { type: "user", user_id: person.id },
        { type: "resource", room_id: room.id },
      ],
      need_notification: true,
    });
  });
  it("does not report a failed invitation as a failed event or replay it", async () => {
    const { desk, call, preview } = fixture();
    const { ticket } = await preview(create);
    const real = call.getMockImplementation();
    call.mockImplementation(async (...args) =>
      args[0] === "invite" ? Promise.reject(Error("timeout")) : real?.(...args),
    );
    expect((await desk.confirm(owner, ticket, signal)).status).toBe("partial");
    expect((await desk.confirm(owner, ticket, signal)).status).toBe("stale");
    expect(call.mock.calls.filter((c) => c[0] === "create_event")).toHaveLength(1);
  });
  it("checks live ownership and refuses a changed or recurring event", async () => {
    const { desk, original, call, preview } = fixture();
    const entry = await original();
    const draft: FeishuDraft = {
      kind: "edit",
      original: entry,
      title: "Changed",
      day,
      start: 720,
      end: 780,
    };
    const { ticket } = await preview(draft);
    const real = call.getMockImplementation();
    for (const change of [
      { summary: "Other" },
      { recurrence: "weekly" },
      { organizer_calendar_id: "elsewhere" },
    ]) {
      call.mockImplementation(async (...args) =>
        args[0] === "inspect_event" ? { event: { ...event, ...change } } : real?.(...args),
      );
      expect((await desk.review(owner, draft, signal)).status).toBe("stale");
    }
    expect((await desk.confirm(owner, ticket, signal)).status).toBe("stale");
    expect(call.mock.calls.some((c) => c[2] === "PATCH")).toBe(false);
  });
  it("updates only the reviewed event and requires a separate cancellation grant", async () => {
    const { desk, preview, call, original, block } = fixture();
    const entry = await original();
    const edit = await preview({
      kind: "edit",
      original: entry,
      title: "Changed",
      day,
      start: 720,
      end: 780,
    });
    expect((await desk.confirm(owner, edit.ticket, signal)).status).toBe("done");
    expect(call.mock.calls.at(-1)?.slice(1, 3)).toEqual([
      "calendar/v4/calendars/mine/events/abc_0",
      "PATCH",
    ]);
    const d = { kind: "cancel", original: entry } as const;
    block("cancel");
    expect((await desk.review(owner, d, signal)).status).toBe("offline");
    block("");
    const cancel = await preview(d);
    expect((await desk.confirm(owner, cancel.ticket, signal)).status).toBe("done");
    expect(call.mock.calls.at(-1)?.[2]).toBe("DELETE");
  });
  it("rejects malformed IDs, invalid times and unconfirmed writes at RPC boundary", () => {
    for (const draft of [
      { ...create, guests: [] },
      { ...create, end: 600 },
      { ...create, guests: [person, person] },
      { kind: "send", to: { ...group, id: "oc_../?" }, text: "message" },
    ]) {
      expect(
        FeishuMethods["botler.work.feishuReview"].params.safeParse({ account: owner, draft })
          .success,
      ).toBe(false);
    }
    expect(
      FeishuMethods["botler.work.feishuConfirm"].params.safeParse({
        account: owner,
        ticket: randomUUID(),
        confirmed: false,
      }).success,
    ).toBe(false);
  });
});
