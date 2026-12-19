export * from "./calendar.ts";
export * from "./feishu-tools.ts";

import { FeishuMethods } from "./feishu.ts";
import { PlanMethods } from "./plan.ts";

export * from "./feishu.ts";
export * from "./plan.ts";

import { z } from "zod";

const id = z.uuid();
const time = z.iso.datetime().transform((value) => new Date(value).toISOString());
const text = z.string().trim().max(2000);
const title = z.string().trim().min(1).max(200);
const original = z.string().trim().min(1).max(8000);
const version = z.number().int().positive();
export const WorkStatusSchema = z.enum([
  "active",
  "decision",
  "review",
  "waiting",
  "paused",
  "done",
]);
export const WorkFieldsSchema = z.strictObject({
  title,
  project: text,
  deadline: time.nullable(),
  latestAction: time.nullable(),
  dependency: text,
  followUp: text,
  stopCondition: text,
  owner: text,
  recipient: text,
});
const draft = z.string().max(12000);
const scenario = z.enum(["bracket", "corrected", "schedule", "site", "shoot"]);
const MaterialSchema = z.strictObject({
  id,
  kind: z.enum(["project", "meeting"]),
  title,
  body: z.string().trim().max(8000),
  createdAt: time,
});
export type WorkMaterial = z.infer<typeof MaterialSchema>;
const endpoint = z.enum(["desktop", "feishu"]);
const ReviewSchema = z.strictObject({
  result: z.enum(["gap", "fits", "mismatch", "uncertain", "revoked"]),
  depth: z.number().nullable(),
  limit: z.number().nullable(),
  delta: z.number().nullable(),
  drawing: z.boolean(),
  shoot: z.boolean(),
});
export type MeetingReview = z.infer<typeof ReviewSchema>;
const DeliverySchema = z.strictObject({
  destination: endpoint,
  at: time,
  reason: z.enum(["latest_action", "deadline"]),
  state: z.enum(["queued", "sending", "presented", "accepted", "unknown", "failed", "cancelled"]),
  receipt: z.string().nullable(),
});
const WorkItemSchema = WorkFieldsSchema.extend({
  id,
  version,
  status: WorkStatusSchema,
  demo: z.boolean(),
  nextCheck: time.nullable(),
  scenario: scenario.nullable(),
  approved: z.boolean(),
  review: ReviewSchema.nullable(),
  evidenceCount: z.number().int().nonnegative(),
  withdrawn: z.boolean(),
  snoozedUntil: time.nullable(),
  topicId: id.nullable(),
  updatedAt: time,
  currentReminder: z.enum(["latest_action", "deadline"]).nullable(),
});
const activityKinds = z.enum([
  "created",
  "linked",
  "unlinked",
  "investigated",
  "reserved",
  "rescheduled",
  "unreserved",
  "calendar_pending",
  "calendar_rejected",
  "calendar_verified",
  "estimated",
  "remote_completed",
  "updated",
  "waiting",
  "window_confirmed",
  "paused",
  "resumed",
  "completed",
  "reopened",
  "held",
  "released",
  "corrected",
  "submitted",
  "approved",
  "sent",
  "snoozed",
  "referenced",
  "revoked",
  "latest_action",
  "deadline",
]);
const ActivitySchema = z.strictObject({
  id: z.number().int().positive(),
  workId: id,
  title,
  demo: z.boolean(),
  kind: activityKinds,
  at: time,
});
const EvidenceSchema = z.strictObject({
  id,
  grantId: id,
  source: z.enum(["user", "meeting"]),
  text: original.nullable(),
  meetingTitle: title.nullable(),
  revoked: z.boolean(),
});
const WorkDetailSchema = z.strictObject({
  item: WorkItemSchema,
  draft,
  draftVersion: z.number().int().nonnegative(),
  windowConfirmed: z.boolean(),
  route: z.strictObject({ target: id, primary: endpoint, code: z.string() }).nullable(),
  deliveries: z.array(DeliverySchema),
  evidence: z.array(EvidenceSchema),
  activity: z.array(ActivitySchema),
});
const mutation = { operationId: id, id, expectedVersion: version };
const MutationResultSchema = z.strictObject({
  outcome: z.enum(["applied", "duplicate", "stale", "invalid"]),
  detail: WorkDetailSchema,
});
const WorkProposalResultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("chat") }),
  z.strictObject({ status: z.literal("manual") }),
  z.strictObject({
    status: z.literal("proposed"),
    fields: WorkFieldsSchema,
    ambiguous: z.array(WorkFieldsSchema.keyof()).max(9),
  }),
]);
export const WorkActionSchema = z.enum([
  "wait",
  "confirm_window",
  "pause",
  "resume",
  "complete",
  "reopen",
  "hold",
  "release",
  "correct_sample",
  "submit_review",
  "approve",
  "sent",
  "snooze",
]);

const page = z.number().int().positive().optional();

import { teamMethods } from "./team.ts";

export * from "./team.ts";

export const BotlerMethods = {
  ...teamMethods,
  ...FeishuMethods,
  ...PlanMethods,
  "botler.work.review": {
    params: z.strictObject({
      operationId: id,
      meetingIds: z.array(id).length(3),
      title,
      deadline: time,
      topicId: id.optional(),
    }),
    result: MutationResultSchema,
  },
  "botler.work.targets": {
    params: z.strictObject({}),
    result: z.strictObject({
      items: z.array(z.strictObject({ id, label: title, connected: z.boolean() })),
    }),
  },
  "botler.work.route": {
    params: z.strictObject({
      ...mutation,
      binding: z.strictObject({ target: id, primary: endpoint }).nullable(),
    }),
    result: MutationResultSchema,
  },
  "botler.work.propose": {
    params: z.strictObject({ text: original, manual: z.boolean().optional() }),
    result: WorkProposalResultSchema,
  },
  "botler.work.create": {
    params: z.strictObject({
      operationId: id,
      fields: WorkFieldsSchema,
      original: original.optional(),
      topicId: id.optional(),
      meetingId: id.optional(),
      draft: draft.optional(),
    }),
    result: MutationResultSchema,
  },
  "botler.work.list": {
    params: z.strictObject({
      before: page,
      activityBefore: page,
      demo: z.boolean().optional(),
      status: WorkStatusSchema.optional(),
    }),
    result: z.strictObject({
      items: z.array(WorkItemSchema),
      activity: z.array(ActivitySchema),
      before: page,
      activityBefore: page,
      reminders: z.number().int().nonnegative(),
      demoAvailable: z.boolean(),
      simulatedAt: time.nullable(),
    }),
  },
  "botler.work.get": {
    params: z.strictObject({ id }),
    result: WorkDetailSchema,
  },
  "botler.work.update": {
    params: z.strictObject({
      ...mutation,
      fields: WorkFieldsSchema.partial().optional(),
      draft: draft.optional(),
    }),
    result: MutationResultSchema,
  },
  "botler.work.act": {
    params: z.strictObject({ ...mutation, action: WorkActionSchema, draft: draft.optional() }),
    result: MutationResultSchema,
  },
  "botler.work.revoke": {
    params: z.strictObject({ ...mutation, grantId: id }),
    result: MutationResultSchema,
  },
  "botler.work.correct": {
    params: z.strictObject({ ...mutation, grantId: id, text: original }),
    result: MutationResultSchema,
  },
  "botler.work.materials": {
    params: z.strictObject({ before: page, kind: MaterialSchema.shape.kind }),
    result: z.strictObject({ items: z.array(MaterialSchema), before: page }),
  },
  "botler.work.addMaterial": {
    params: z.strictObject({
      id,
      kind: MaterialSchema.shape.kind,
      title,
      body: z.string().trim().max(8000),
    }),
    result: z.strictObject({ ok: z.boolean() }),
  },
  "botler.work.removeMaterial": {
    params: z.strictObject({ id }),
    result: z.strictObject({ ok: z.boolean() }),
  },
  "botler.work.plan": {
    params: z.strictObject({
      text: original,
      history: z.array(z.strictObject({ question: original, answer: draft })).max(6),
    }),
    result: z.strictObject({ answer: draft }),
  },
  "botler.work.demo": {
    params: z.strictObject({
      language: z.enum(["zh", "en"]),
      reset: z.boolean().optional(),
      advance: z.boolean().optional(),
    }),
    result: z.strictObject({ ok: z.literal(true) }),
  },
} as const;

export const BotlerEvents = {
  "botler.work.changed": z.strictObject({ id: id.optional() }),
} as const;
export type WorkFields = z.infer<typeof WorkFieldsSchema>;
export type WorkItem = z.infer<typeof WorkItemSchema>;
export type WorkDetail = z.infer<typeof WorkDetailSchema>;
export type WorkActivity = z.infer<typeof ActivitySchema>;
export type WorkAction = z.infer<typeof WorkActionSchema>;
export type WorkActionInput = z.infer<(typeof BotlerMethods)["botler.work.act"]["params"]>;
export type WorkMutation = z.infer<typeof MutationResultSchema>;
export type WorkList = z.infer<(typeof BotlerMethods)["botler.work.list"]["result"]>;
export type WorkProposal = z.infer<typeof WorkProposalResultSchema>;
export type WorkParams<K extends keyof typeof BotlerMethods> = z.infer<
  (typeof BotlerMethods)[K]["params"]
>;
