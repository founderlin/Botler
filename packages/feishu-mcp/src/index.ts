import {
  type FeishuDraft,
  FeishuMethods,
  type FeishuQuery,
  feishuReadTools,
  PlanMethods,
} from "@pibot/botler-contract";
import { callMessagingTool, type MessagingModule, type MessagingTool } from "@pibot/messaging-mcp";
import { z } from "zod";
import { FeishuWork } from "./feishu.ts";
import { loadHistory } from "./feishu-history.ts";

export {
  type HistoryResult,
  type HistoryWindow,
  historyWindow,
  joinTime,
} from "./feishu-history.ts";

const read = FeishuMethods["botler.work.feishuRead"];
const review = FeishuMethods["botler.work.feishuReview"];
const transcript = PlanMethods["botler.work.transcript"];
const writes = {
  send: "feishu_message_send",
  create: "feishu_event_create",
  edit: "feishu_event_edit",
  cancel: "feishu_event_cancel",
} as const;
export type ReadName = keyof typeof feishuReadTools;
const names = Object.keys(feishuReadTools) as ReadName[];

/** Authentication and final confirmation are host controls, never MCP tools. */
export class FeishuMcp extends FeishuWork {
  userModule(account: string, approvedSource?: string): MessagingModule {
    const tools: MessagingTool[] = names.map((name) => {
      const { binding, schema, description } = feishuReadTools[name];
      return {
        name,
        description,
        input: schema,
        operation: binding === "transcript" ? "confirm_read" : "read",
        output: binding === "transcript" ? transcript.result : read.result,
        execute: async (args, signal) => {
          if (binding === "transcript") {
            if (
              args.source !== approvedSource ||
              !approvedSource ||
              this.grant("minutes")?.account !== account
            )
              return { status: "denied" };
            return this.transcript(approvedSource, signal);
          }
          return this.desk.read(
            account,
            read.params.shape.query.parse({ ...args, kind: binding }),
            signal,
          );
        },
      };
    });
    for (const option of review.params.shape.draft.options) {
      const { kind, ...fields } = option.shape;
      tools.push({
        name: writes[kind.value],
        operation: "confirm_write",
        description:
          "Prepare a Feishu " + kind.value + " preview. Only a desktop confirmation can commit it.",
        input: z.strictObject(fields),
        output: review.result,
        execute: async (args, signal) =>
          this.desk.review(
            account,
            review.params.shape.draft.parse({ ...args, kind: kind.value }),
            signal,
          ),
      });
    }
    return { platform: "feishu", identity: "user", tools };
  }
  async invoke(
    account: string,
    name: ReadName,
    args: Record<string, unknown>,
    signal: AbortSignal,
    approvedSource?: string,
  ) {
    const result = await callMessagingTool(
      this.userModule(account, approvedSource),
      name,
      args,
      signal,
    );
    return name === "feishu_minutes_transcript"
      ? transcript.result.parse(result)
      : read.result.parse(result);
  }
  async read(account: string, query: FeishuQuery, signal: AbortSignal) {
    const { kind, ...args } = query;
    const name = names.find((n) => feishuReadTools[n].binding === kind);
    if (!name) throw Error("unknown_feishu_query");
    return read.result.parse(await this.invoke(account, name, args, signal));
  }
  async review(account: string, draft: FeishuDraft, signal: AbortSignal) {
    const { kind, ...args } = draft;
    return review.result.parse(
      await callMessagingTool(this.userModule(account), writes[kind], args, signal),
    );
  }
  async previewTranscript(source: string, signal: AbortSignal) {
    const account = this.grant("minutes")?.account;
    if (!account) return { status: this.status("minutes") };
    return transcript.result.parse(
      await this.invoke(account, "feishu_minutes_transcript", { source }, signal, source),
    );
  }
}

const history = z.strictObject({
  rows: z
    .array(z.strictObject({ time: z.string(), speaker: z.string(), text: z.string().max(1500) }))
    .max(100),
  limited: z.boolean(),
});

// The adapter binds the current verified group, date range and tenant transport. Even a
// malformed tools/call cannot substitute another chat, identity or query window.
export async function botGroupHistory(
  ...[get, extract, botId, chatId, window, signal]: Parameters<typeof loadHistory>
) {
  const name = "feishu_bot_group_history";
  const module: MessagingModule = {
    platform: "feishu",
    identity: "tenant",
    tools: [
      {
        name,
        description: "Read only the current authorized Feishu group window.",
        operation: "read",
        input: z.strictObject({}),
        output: history,
        execute: (_, request) =>
          loadHistory(get, extract, botId, chatId, window, AbortSignal.any([signal, request])),
      },
    ],
  };
  return history.parse(await callMessagingTool(module, name, {}, signal));
}
