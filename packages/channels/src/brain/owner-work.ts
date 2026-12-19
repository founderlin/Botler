import { createHash } from "node:crypto";
import type { ChannelAccountRecord, ChannelConversationRecord } from "../store/index.ts";

export interface OwnerWork {
  teamScope?(): string | null;
  team?: import("@pibot/botler-contract").TeamHandler;
  connect(port: {
    groups?(): import("@pibot/botler-contract").TeamGroup[];
    identity?(): Promise<
      { appId: string; appSecret: string; openId: string; account: string } | undefined
    >;
    active?(account: string): boolean;
    targets(): { id: string; label: string; connected: boolean }[];
    send(
      target: string,
      text: string,
      valid: () => boolean,
      signal: AbortSignal,
    ): Promise<string | null>;
  }): void;
  changed(): void;
  confirm(target: string, code: string, release: boolean): boolean;
}

// Re-pairing, changing the owner or rotating to a different app must invalidate the old grant.
// Only this opaque identifier is used to bind work and reminders.
export function ownerKey(account: ChannelAccountRecord, chat: ChannelConversationRecord) {
  const value = createHash("sha256")
    .update(
      JSON.stringify([
        account.id,
        account.platformAccountId,
        chat.personId,
        chat.id,
        chat.platformChatId,
      ]),
    )
    .digest("hex");
  return [
    value.slice(0, 8),
    value.slice(8, 12),
    "5" + value.slice(13, 16),
    "8" + value.slice(17, 20),
    value.slice(20, 32),
  ].join("-");
}

export function ownerCommand(text: string) {
  const match = /^(确认完成|确认放行|done|release)\s+(B[0-9A-F]{12}-[1-9][0-9]{0,9})$/i.exec(
    text.trim(),
  );
  if (!match?.[1] || !match[2]) return null;
  return { release: /^(确认放行|release)$/i.test(match[1]), code: match[2] };
}
