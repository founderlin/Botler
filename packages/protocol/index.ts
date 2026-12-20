import { z } from "zod";

export const id = z.string().regex(/^[\w-]{1,128}$/);
const modelName = z.string().regex(/^[\w.-]{1,96}$/);
export const member = z.object({ id, name: z.string().trim().min(1).max(120) });
export type Member = z.infer<typeof member>;
export const status = z.enum(["pending", "notified", "claimed", "active", "blocked", "review", "done"]);
export type Status = z.infer<typeof status>;
const common = {
  id,
  title: z.string().trim().min(1).max(300),
  source: z.string().min(1).max(250),
  created: z.number(),
  author: id,
  shared: z.boolean(),
  rev: z.number().int().positive(),
};
export const task = z.object({
  ...common,
  type: z.literal("task"),
  assignee: member,
  due: z.iso.date().optional(),
  status,
  obstacle: z.string().max(300).optional(),
  delivery: z.enum(["none", "sending", "sent", "failed", "unknown"]).default("none"),
  uuid: id,
  message: id.optional(),
  dirty: z.boolean().optional(),
  reminder: z
    .object({ uuid: id, state: z.enum(["sending", "failed", "sent", "unknown"]), at: z.number() })
    .optional(),
});
export const decision = z.object({
  ...common,
  type: z.literal("decision"),
  why: z.string().max(500),
  previous: id.optional(),
  archived: z.boolean(),
  version: z.number().int().positive(),
});
export const entry = z.discriminatedUnion("type", [task, decision]);
export type Entry = z.infer<typeof entry>;
export type Task = z.infer<typeof task>;
export type Decision = z.infer<typeof decision>;
export const suggestion = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("task"),
    title: common.title,
    person: z.string().max(120),
    due: z.iso.date().optional(),
  }),
  z.object({
    type: z.literal("decision"),
    title: common.title,
    why: z.string().max(500),
    previous: id.optional(),
  }),
  z.object({ type: z.literal("archive"), title: common.title, previous: id }),
  z.object({
    type: z.literal("remind"),
    title: common.title,
    previous: id,
    person: z.string().optional(),
    due: z.iso.date().optional(),
  }),
]);
export type Suggestion = z.infer<typeof suggestion>;
export const draft = z.object({
  id,
  proposal: suggestion,
  source: common.source,
  author: id,
  shared: z.boolean(),
  rev: common.rev,
  created: z.number(),
  chat: id,
  card: id.optional(),
});
export type Draft = z.infer<typeof draft>;
export const transition = z.enum(["claim", "start", "block", "submit", "accept"]);
export type Transition = z.infer<typeof transition>;
export const action = z.enum([
  ...transition.options,
  "save",
  "notify",
  "ignore",
  "edit",
  "remind",
  "archive",
  "refresh",
  "verifyCard",
  "linkGroup",
  "saveFile",
  "forwardFile",
]);
export const button = z.object({ id, rev: common.rev, action, choice: id.optional() });
export type Button = z.infer<typeof button>;
const single = z.object({
  key: id,
  owner: id.optional(),
  bot: member.optional(),
  cardVerifiedAt: z.number().positive().optional(),
  dm: id.optional(),
  group: id.optional(),
  name: z.string().max(120).optional(),
  members: z.array(member).max(100),
});
// Older databases contain only the first project. Its key and records stay in place.
export const scope = single.extend({
  additional: z.array(single).optional(),
  desktopKey: id.optional(),
  privateKey: id.optional(),
});
export type Scope = z.infer<typeof scope>;
export function projects(root: Scope): Scope[] {
  const { owner, dm, bot, cardVerifiedAt } = root;
  return [
    root,
    ...(root.additional ?? []).map((child) => Object.assign(child, { owner, dm, bot, cardVerifiedAt })),
  ];
}
export function projectLabels(root: Scope) {
  const all = projects(root).filter((p) => p.group);
  return all.map((p, i) => ({ key: p.key, name: p.name || p.group || "", number: i + 1 }));
}
export const request = z.discriminatedUnion("op", [
  z.object({ op: z.literal("read"), page: z.int().min(1).max(1000).default(1) }),
  z.object({ op: z.literal("save"), proposal: suggestion, notify: z.boolean(), group: id }),
  z.object({ op: z.literal("act"), button, reason: z.string().trim().max(300).optional() }),
  z.object({
    op: z.literal("connect"),
    appId: z
      .string()
      .trim()
      .regex(/^cli_[a-zA-Z0-9]{6,80}$/),
  }),
  z.object({ op: z.literal("setup"), action: z.enum(["console", "permissions", "history", "binding"]) }),
  z.object({ op: z.literal("rotateSecret") }),
  z.object({ op: z.literal("selectProject"), key: id }),
  z.object({ op: z.literal("openFile"), key: id, id }),
  z.object({ op: z.literal("listFiles"), key: id, page: z.int().positive().max(10000) }),
  z.object({ op: z.literal("unlink") }),
  z.object({ op: z.literal("pair") }),
  z.object({ op: z.literal("sync") }),
  z.object({ op: z.literal("authorizeKeychain") }),
  z.object({ op: z.literal("localLogin") }),
  z.object({ op: z.literal("analyze"), text: z.string().trim().min(1).max(8000) }),
  z.object({ op: z.literal("login") }),
  z.object({ op: z.literal("logout") }),
  z.object({ op: z.literal("model"), name: modelName }),
]);
export type Request = z.input<typeof request>;
export const fault = z.enum([
  "invalid",
  "member",
  "missing",
  "denied",
  "stale",
  "network",
  "unknown",
  "history",
  "login",
  "quota",
  "timeout",
  "output",
  "secure",
  "busy",
  "internal",
  "minutes",
  "sync",
  "pairing",
  "clipboard",
  "credentials",
  "bot",
  "groupInfo",
  "members",
  "deliveryPermission",
  "sourceUnavailable",
  "forwardFailed",
  "saveFailed",
  "fileTooLarge",
]);
export type Fault = z.infer<typeof fault>;
export class Problem extends Error {
  constructor(readonly code: Fault) {
    super(code);
  }
}
export function codeOf(err: unknown): Fault {
  if (err instanceof Problem) return err.code;
  if (err instanceof z.ZodError) return "invalid";
  if (err instanceof Error && ["AbortError", "TimeoutError"].includes(err.name)) return "timeout";
  return "internal";
}
export const savedFile = z.object({
  id,
  title: z.string().min(1).max(240),
  kind: z.enum(["file", "document"]),
  at: z.number(),
});
export const snapshot = z.object({
  project: single,
  projects: z.array(z.object({ key: id, name: z.string(), number: z.int().positive() })).default([]),
  entries: z.array(entry),
  files: z.object({ items: z.array(savedFile), more: z.boolean(), page: z.int().positive() }).optional(),
  more: z.boolean(),
  demo: z.boolean(),
  appId: z.string().optional(),
  pin: z.string().optional(),
  checkedAt: z.number().optional(),
  connection: z.enum(["offline", "connecting", "connected", "failed"]),
  account: z.string().optional(),
  models: z.array(modelName),
  model: modelName,
  used: z.int().nonnegative(),
  notice: fault.optional(),
  localLogin: z.boolean().optional(),
  keychain: z.enum(["unused", "pending", "automatic"]).optional(),
  analysis: z.object({ items: z.array(suggestion), pending: z.array(z.string()) }).optional(),
  version: z.string(),
  language: z.enum(["zh", "en"]),
});
export type Snapshot = z.infer<typeof snapshot>;
export const response = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), value: snapshot }),
  z.object({ ok: z.literal(false), code: fault }),
]);
export type Response = z.infer<typeof response>;
export interface Bridge {
  run(input: Request): Promise<Response>;
  listen(callback: () => void): () => void;
}

const next: Record<Transition, Task["status"][]> = {
  claim: ["notified"],
  start: ["claimed", "blocked"],
  block: ["claimed", "active"],
  submit: ["active", "claimed"],
  accept: ["review"],
};
export function day(now = Date.now()) {
  return new Date(now + 28800000).toISOString().slice(0, 10);
}
export function uid() {
  return crypto.randomUUID().replaceAll("-", "").slice(0, 10);
}
export function available(task: Task) {
  return transition.options.filter((a) => next[a].includes(task.status));
}
