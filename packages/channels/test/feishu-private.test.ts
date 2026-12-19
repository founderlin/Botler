import { expect, it, vi } from "vitest";
import { feishuAdapter } from "../src/brain/adapters/feishu.ts";
import { encodeFeishuFrame, FEISHU_FRAME_DATA } from "../src/brain/adapters/feishu-proto.ts";
import { type ChannelSocket, openWebSocket } from "../src/brain/adapters/ws.ts";

vi.mock("../src/brain/adapters/ws.ts", () => ({ openWebSocket: vi.fn() }));

it("delivers a private Feishu event once without address book permissions", async () => {
  let emit: Parameters<ChannelSocket["onMessage"]>[0] | undefined;
  let closed: Parameters<ChannelSocket["onClose"]>[0] | undefined;
  const ack = vi.fn();
  vi.mocked(openWebSocket).mockResolvedValue({
    isOpen: true,
    sendBinary: ack,
    sendText: vi.fn(),
    close: () => closed?.({ code: 1000, reason: "done" }),
    onMessage: (handler) => {
      emit = handler;
    },
    onClose: (handler) => {
      closed = handler;
    },
    onError: vi.fn(),
  });
  const message = vi.fn();
  const action = vi.fn(async ({ ack }: { ack: () => Promise<void> }) => ack());
  const posted: unknown[] = [];
  const controller = new AbortController();
  const connection = await feishuAdapter().connect(
    { platform: "feishu", appId: "example", appSecret: "fake", lark: false },
    { message, action, cursor: vi.fn(), status: vi.fn() },
    {
      cursor: null,
      signal: controller.signal,
      fetch: async (url, init) => {
        if (String(url).includes("/im/v1/messages?")) {
          posted.push(JSON.parse(String(init?.body)));
          return Response.json({ code: 0, data: { message_id: "om_card" } });
        }
        if (String(url).includes("/members?"))
          return Response.json({
            code: 0,
            data: { items: [{ member_id: "ou_owner", name: "Owner" }], has_more: false },
          });
        if (String(url).includes("contact/"))
          return Response.json({ code: 99991672 }, { status: 403 });
        if (String(url).includes("tenant_access_token"))
          return Response.json({ code: 0, tenant_access_token: "test" });
        if (String(url).includes("/bot/v3/info"))
          return Response.json({ code: 0, bot: { open_id: "ou_bot", app_name: "Botler" } });
        return Response.json({ code: 0, data: { URL: "wss://example.invalid/ws?service_id=45" } });
      },
    },
  );
  try {
    const frame = encodeFeishuFrame({
      method: FEISHU_FRAME_DATA,
      service: 45,
      seqId: 1n,
      logId: 3n,
      headers: [
        { key: "type", value: "event" },
        { key: "sum", value: "1" },
        { key: "seq", value: "0" },
      ],
      payload: Buffer.from(
        JSON.stringify({
          schema: "2.0",
          header: { event_type: "im.message.receive_v1", event_id: "ev_test" },
          event: {
            sender: { sender_type: "user", sender_id: { open_id: "ou_owner" } },
            message: {
              message_id: "om_test",
              chat_id: "oc_test",
              chat_type: "p2p",
              message_type: "text",
              content: JSON.stringify({ text: "你好" }),
              mentions: null,
              thread_id: null,
            },
          },
        }),
      ),
    });
    emit?.(frame);
    emit?.(frame);
    expect(ack).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(message).toHaveBeenCalledTimes(1));
    expect(message).toHaveBeenCalledWith(
      expect.objectContaining({
        chatId: "oc_test",
        chatKind: "dm",
        addressed: true,
        text: "你好",
        sender: expect.objectContaining({ id: "ou_owner" }),
      }),
    );
    const signal = controller.signal;
    expect(await connection.teamMembers?.("oc_test", signal)).toEqual([
      { id: "ou_owner", name: "Owner" },
    ]);
    const data = "team:aaaaaaaaaaaa:2:claim";
    const key = "90f82cc2-2724-47ec-a54c-af2de95cddfa";
    expect(
      await connection.teamSend?.(
        "oc_test",
        { body: "test", mention: "ou_owner", buttons: [[{ label: "claim", data }]] },
        key,
        signal,
      ),
    ).toBe("om_card");
    expect(posted).toEqual([
      expect.objectContaining({
        uuid: key,
        receive_id: "oc_test",
        msg_type: "interactive",
        content: expect.stringContaining(data),
      }),
    ]);
    const click = (app: string, id: string) =>
      encodeFeishuFrame({
        method: FEISHU_FRAME_DATA,
        service: 45,
        seqId: 2n,
        logId: 4n,
        headers: [
          { key: "type", value: "card" },
          { key: "sum", value: "1" },
          { key: "seq", value: "0" },
        ],
        payload: Buffer.from(
          JSON.stringify({
            schema: "2.0",
            header: { app_id: app, event_id: id, event_type: "card.action.trigger" },
            event: {
              operator: { open_id: "ou_owner" },
              action: { value: { pibot_action: data } },
              context: { open_message_id: "om_card", open_chat_id: "oc_test" },
            },
          }),
        ),
      });
    emit?.(click("other", "ev_wrong"));
    emit?.(click("example", "ev_clicked"));
    emit?.(click("example", "ev_clicked"));
    await vi.waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "ev_clicked",
        data,
        chatId: "oc_test",
        messageId: "om_card",
        sender: expect.objectContaining({ id: "ou_owner" }),
      }),
    );
  } finally {
    await connection.close();
  }
});
