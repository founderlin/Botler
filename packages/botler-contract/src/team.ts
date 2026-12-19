import { z } from "zod";

export type TeamCard = {
  body: string;
  mention?: string;
  buttons?: { label: string; data: string }[][];
};
export type TeamGroup = { id: string; label: string };
export type TeamEvent = {
  actor: string;
  chat: string;
  message: string;
  text: string;
  action?: string;
  eventId?: string;
  mentioned: boolean;
};
export type TeamRoute = {
  scope: string;
  group: string;
  label: string;
  owner: string;
  dm: string;
  current: () => boolean;
  members: (signal: AbortSignal) => Promise<{ id: string; name: string }[]>;
  history: (
    window: { start: number; end: number; omit: string },
    signal: AbortSignal,
  ) => Promise<{ rows: { time: string; speaker: string; text: string }[]; limited: boolean }>;
  send: (chat: string, card: TeamCard, key: string, signal: AbortSignal) => Promise<string>;
};
export type TeamHandler = (
  event: TeamEvent,
  route: TeamRoute,
  signal: AbortSignal,
) => Promise<string | undefined>;

export const teamConfig = z.strictObject({
  group: z.string().min(1).max(100).nullable(),
  messages: z.number().int().min(1).max(100),
  daily: z.number().int().min(1).max(100),
});
export const teamStates = [
  "pending",
  "notified",
  "claimed",
  "working",
  "review",
  "done",
  "blocked",
] as const;
export type TeamState = (typeof teamStates)[number];
export const teamMethods = {
  "botler.work.team": {
    params: z.strictObject({
      save: teamConfig.optional(),
      page: z.number().int().min(0).max(10000).optional(),
    }),
    result: z.strictObject({
      config: teamConfig,
      used: z.number().int(),
      model: z.string(),
      groups: z.array(z.strictObject({ id: z.string(), label: z.string() })),
      tasks: z.array(z.string()),
      decisions: z.array(z.string()),
      more: z.boolean(),
    }),
  },
};
export type TeamConfig = z.infer<typeof teamConfig>;
export type TeamView = z.infer<(typeof teamMethods)["botler.work.team"]["result"]>;
