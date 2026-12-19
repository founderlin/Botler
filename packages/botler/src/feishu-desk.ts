import { randomUUID } from "node:crypto";
import type {
  FeishuDraft,
  FeishuQuery,
  FeishuResult,
  WorkPermission,
} from "@pibot/botler-contract";
import { z } from "zod";
import { applyAppointment, mine } from "./feishu-agenda.ts";
import { availability, directory, readPermission, type Session } from "./feishu-read.ts";

export class FeishuRejected extends Error {
  constructor(readonly status: "denied" | "failed" | "expired") {
    super("feishu_rejected");
  }
}
type Ticket = {
  key: string;
  account: string;
  draft: FeishuDraft;
  expires: number;
  authorization: AbortSignal;
  calendar?: string;
  conflict: boolean;
};
function failure(e: unknown, writing = false): FeishuResult {
  if (e instanceof FeishuRejected) return { status: e.status };
  return { status: writing ? "unknown" : "failed" };
}
const required = (d: FeishuDraft) =>
  d.kind === "send" ? "send" : d.kind === "cancel" ? "cancel" : "calendar";

export class FeishuDesk {
  private pending?: Ticket;
  private expiry?: ReturnType<typeof setTimeout>;
  private revision = 0;
  writing = false;
  constructor(
    private session: (
      permission: WorkPermission,
      account: string,
      signal: AbortSignal,
    ) => Session | undefined,
    private audit: (action: string) => void,
  ) {}
  clear() {
    clearTimeout(this.expiry);
    this.pending = undefined;
    this.revision++;
  }
  async read(account: string, q: FeishuQuery, signal: AbortSignal): Promise<FeishuResult> {
    const s = this.session(readPermission(q), account, signal);
    if (!s) return { status: "offline" };
    try {
      const result: FeishuResult =
        q.kind === "agenda"
          ? { status: "agenda", events: await (await mine(s)).list(q.day) }
          : q.kind === "availability"
            ? await availability(s, q)
            : await directory(s, q);
      return s.authorization.aborted || signal.aborted ? { status: "offline" } : result;
    } catch (e) {
      return failure(e);
    }
  }
  async review(account: string, draft: FeishuDraft, signal: AbortSignal): Promise<FeishuResult> {
    if (this.writing) return { status: "busy" };
    this.clear();
    const revision = this.revision;
    const s = this.session(required(draft), account, signal);
    if (!s) return { status: "offline" };
    try {
      const calendar = draft.kind === "cancel" ? this.session("calendar", account, signal) : s;
      if (!calendar) return { status: "offline" };
      const check =
        draft.kind === "send"
          ? { conflict: false, calendar: undefined }
          : await (await mine(calendar)).inspect(draft);
      if (!check || revision !== this.revision || signal.aborted || s.authorization.aborted)
        return { status: "stale" };
      const key = randomUUID();
      this.pending = {
        key,
        account,
        draft,
        authorization: s.authorization,
        expires: Date.now() + 120000,
        ...check,
      };
      this.expiry = setTimeout(() => this.clear(), 120000);
      this.expiry.unref();
      return { status: "review", ticket: key, draft, conflict: check.conflict };
    } catch (e) {
      return failure(e);
    }
  }
  async confirm(account: string, key: string, signal: AbortSignal): Promise<FeishuResult> {
    if (this.writing) return { status: "busy" };
    const ticket = this.pending;
    if (!ticket || ticket.account !== account || ticket.key !== key) return { status: "stale" };
    // Consume before any await. A lost receipt is never grounds for replaying the message.
    this.clear();
    const revision = this.revision;
    const { draft } = ticket;
    const s = this.session(required(draft), account, signal);
    if (!s || s.authorization !== ticket.authorization || Date.now() >= ticket.expires)
      return { status: "stale" };
    this.writing = true;
    let submitted = false;
    try {
      this.audit("approved_" + draft.kind);
      signal.throwIfAborted();
      if (draft.kind === "send") {
        submitted = true;
        const target = draft.to.kind === "group" ? "chat_id" : "open_id";
        const response = await s.call(
          "send_" + draft.to.kind,
          "im/v1/messages?receive_id_type=" + target,
          "POST",
          {
            receive_id: draft.to.id,
            msg_type: "text",
            content: JSON.stringify({ text: draft.text }),
            uuid: key,
          },
        );
        const data = z.object({ message_id: z.string().min(1).max(512) }).parse(response);
        this.audit("accepted_" + draft.kind);
        return { status: "done", receipt: data.message_id };
      }
      const calendar = this.session("calendar", account, signal);
      if (!calendar) return { status: "offline" };
      const port = await mine(calendar);
      const check = await port.inspect(draft);
      if (
        !check ||
        check.calendar !== ticket.calendar ||
        check.conflict !== ticket.conflict ||
        revision !== this.revision ||
        Date.now() >= ticket.expires ||
        s.authorization.aborted ||
        signal.aborted
      )
        return { status: "stale" };
      submitted = true;
      const result = await applyAppointment(s, port.url, draft, key);
      this.audit(result.status + "_" + draft.kind);
      return result;
    } catch (e) {
      const result = failure(e, submitted);
      this.audit(result.status + "_" + draft.kind);
      return result;
    } finally {
      this.writing = false;
    }
  }
}
