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
  const controller = new AbortController();
  const connection = await feishuAdapter().connect(
    { platform: "feishu", appId: "example", appSecret: "fake", lark: false },
    { message, action: vi.fn(), cursor: vi.fn(), status: vi.fn() },
    {
      cursor: null,
      signal: controller.signal,
      fetch: async (url) => {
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
  } finally {
    await connection.close();
  }
});
