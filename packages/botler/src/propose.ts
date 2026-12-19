import { WorkFieldsSchema, type WorkProposal } from "@pibot/botler-contract";
import { z } from "zod";
import { workProposalPrompts } from "./prompts/work-proposal.ts";

type DraftModel = (instruction: string, text: string, signal: AbortSignal) => Promise<unknown>;

const delegation =
  /(?:帮我.{0,12}(?:盯|跟进|催|登记|记下|记住|追踪|提醒|安排)|(?:新建|登记|记录)(?:一个|一项)?(?:委托|待办)|(?:记得|记一下|提醒我|跟进一下|盯一下)|\b(?:track|follow up on|follow up with|remind me|create a task|add a task|keep an eye on)\b)/iu;

const optionalText = WorkFieldsSchema.shape.project.nullish().transform((value) => value ?? "");
const draftTime = z.string().max(40).nullish();
const localMinute = z.iso.datetime({ local: true, precision: -1 }).length(16);
const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" });
const shanghaiOffset = 8 * 3_600_000;
const modelDraft = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("chat") }),
  z.strictObject({
    status: z.literal("proposed"),
    fields: WorkFieldsSchema.extend({
      project: optionalText,
      deadline: draftTime,
      latestAction: draftTime,
      dependency: optionalText,
      followUp: optionalText,
      stopCondition: optionalText,
      owner: optionalText,
      recipient: optionalText,
    }),
    ambiguous: z.array(WorkFieldsSchema.keyof()).max(9).default([]),
  }),
]);

function shanghaiMinute(value?: string | null) {
  const parsed = localMinute.safeParse(value);
  return parsed.success ? new Date(`${parsed.data}:00+08:00`).toISOString() : null;
}

function nearestWeekdayDeadline(text: string, deadline: string, localClock: number) {
  if (
    /(?:上|下|本|这)(?:个)?(?:周|星期|礼拜)|今天|明天|后天|月底|\d+\s*(?:月|日|号(?!线|机|位))|\d{4}-\d{2}-\d{2}/u.test(
      text,
    )
  )
    return deadline;
  const matches = [...text.matchAll(/(?:周|星期|礼拜)([一二三四五六日天])/gu)];
  const match = matches[0];
  if (matches.length !== 1 || !match?.[1]) return deadline;
  const timeAndCutoff = text.slice(match.index + match[0].length);
  if (
    !/^\s*(?:早上|上午|中午|下午|傍晚|晚上)?\s*[零〇一二两三四五六七八九十\d]+(?:[:：]\d{2}|点(?:整|半)?|时)\s*(?:前|截止)/u.test(
      timeAndCutoff,
    )
  )
    return deadline;
  const localDeadline = new Date(localClock);
  const modelTime = new Date(Date.parse(deadline) + shanghaiOffset);
  const namedDay = "日一二三四五六".indexOf(match[1] === "天" ? "日" : match[1]);
  const delta = (namedDay - localDeadline.getUTCDay() + 7) % 7;
  localDeadline.setUTCHours(modelTime.getUTCHours(), modelTime.getUTCMinutes(), 0, 0);
  localDeadline.setUTCDate(
    localDeadline.getUTCDate() + (delta || (localDeadline.valueOf() <= localClock ? 7 : 0)),
  );
  return new Date(localDeadline.valueOf() - shanghaiOffset).toISOString();
}

export async function proposeWork(
  text: string,
  model: DraftModel | undefined,
  now: Date,
  signal: AbortSignal,
): Promise<WorkProposal> {
  if (!delegation.test(text)) return { status: "chat" };
  if (!model) return { status: "manual" };
  const localClock = now.valueOf() + shanghaiOffset;
  const local = new Date(localClock).toISOString().replace("Z", "+08:00");
  const calendar = Array.from({ length: 14 }, (_, days) => {
    const date = new Date(localClock + days * 86_400_000);
    return `${weekday.format(date)} ${date.toISOString().slice(0, 10)}`;
  }).join(", ");
  try {
    const candidate = await model(
      workProposalPrompts.extract({ now: local, calendar }),
      text,
      signal,
    );
    signal.throwIfAborted();
    const parsed = modelDraft.safeParse(candidate);
    if (!parsed.success) return { status: "manual" };
    const proposal = parsed.data;
    if (proposal.status === "chat") return proposal;
    const ambiguous = new Set(proposal.ambiguous);
    let deadline = shanghaiMinute(proposal.fields.deadline);
    let latestAction = shanghaiMinute(proposal.fields.latestAction);
    if (deadline && !latestAction) deadline = nearestWeekdayDeadline(text, deadline, localClock);
    if (proposal.fields.deadline && !deadline) ambiguous.add("deadline");
    if (
      (proposal.fields.latestAction && !latestAction) ||
      (deadline && latestAction && latestAction > deadline)
    ) {
      ambiguous.add("latestAction");
      latestAction = null;
    }
    if (/^(客户|对方|甲方|(?:the |a )?(?:client|customer))$/iu.test(proposal.fields.recipient))
      ambiguous.add("recipient");
    const stopCondition =
      proposal.fields.stopCondition ||
      (/前(?:要|须|需要|得)?发(?:给|出|送)/u.test(text) ? "本人确认已发" : "");
    return {
      ...proposal,
      fields: { ...proposal.fields, deadline, latestAction, stopCondition },
      ambiguous: [...ambiguous],
    };
  } catch {
    signal.throwIfAborted();
    // Provider errors and invalid model output both leave an editable, unsaved form.
    return { status: "manual" };
  }
}
