import type { EventPayloads, MethodParams, MethodResults } from "../../src/aggregate/api.ts";

const id = "7352a50c-144c-43d7-988b-c112f66c8436";
const at = "2026-12-18T07:00:00.000Z";
const fields = {
  title: "Line 2 OCR schedule",
  project: "OCR",
  owner: "",
  recipient: "Client",
  dependency: "Confirm the line stoppage",
  followUp: "Window confirmed",
  stopCondition: "Owner confirms delivery",
  deadline: at,
  latestAction: null,
};
const item = {
  ...fields,
  id,
  version: 1,
  status: "active" as const,
  demo: false,
  nextCheck: at,
  scenario: null,
  review: null,
  topicId: null,
  approved: false,
  evidenceCount: 0,
  withdrawn: false,
  snoozedUntil: null,
  updatedAt: at,
  currentReminder: null,
};
const detail = {
  item,
  draft: "",
  draftVersion: 0,
  windowConfirmed: false,
  route: null,
  deliveries: [],
  evidence: [],
  activity: [],
};
const mutation = { id, operationId: id, expectedVersion: 1 };
const result = { outcome: "applied" as const, detail };
type Name = Extract<keyof MethodParams, `botler.work.${string}`>;
const query = { day: "2026-12-17", demo: true, calendar: false };
const fingerprint = "a".repeat(64);
const planResult = { result: { status: "ok" as const }, badParams: {}, badResult: {} };
export const botlerMethodCases = {
  "botler.work.team": {
    params: {},
    result: {
      config: { group: null, messages: 40, daily: 10 },
      used: 0,
      model: "",
      groups: [],
      tasks: [],
      decisions: [],
      more: false,
    },
    badParams: { save: {} },
    badResult: {},
  },
  "botler.work.feishuRead": {
    params: { account: id, query: { kind: "agenda", day: query.day } },
    result: { status: "agenda", events: [] },
    badParams: {},
    badResult: {},
  },
  "botler.work.feishuReview": {
    params: {
      account: id,
      draft: { kind: "send", to: { kind: "person", id: "ou_abc", name: "Example" }, text: "Hi" },
    },
    result: { status: "offline" },
    badParams: {},
    badResult: {},
  },
  "botler.work.feishuConfirm": {
    params: { account: id, ticket: id, confirmed: true },
    result: { status: "stale" },
    badParams: { account: id, ticket: id, confirmed: false },
    badResult: {},
  },
  "botler.work.day": {
    params: query,
    result: {
      ...query,
      revision: 0,
      windows: [],
      busy: [],
      entries: [],
      fingerprint,
      limited: false,
    },
    badParams: {},
    badResult: {},
  },
  "botler.work.windows": {
    ...planResult,
    params: { day: query.day, demo: true, revision: 0, windows: [] },
  },
  "botler.work.estimate": { ...planResult, params: { id, demo: true, minutes: 20, previous: 30 } },
  "botler.work.book": {
    ...planResult,
    params: { ...query, id, operationId: id, action: "reserve", fingerprint, confirmed: true },
  },
  "botler.work.feishuAccess": {
    params: { permissions: ["groups", "history"], action: "status" },
    result: [
      { permission: "groups", status: "offline" },
      { permission: "history", status: "offline" },
    ],
    badParams: { permissions: [], action: "connect" },
    badResult: [],
  },
  "botler.work.access": {
    params: { permission: "calendar", action: "status" },
    result: { status: "unpaired" },
    badParams: {},
    badResult: {},
  },
  "botler.work.transcript": {
    params: { source: "abc", confirmed: true },
    result: { status: "denied" },
    badParams: {},
    badResult: {},
  },
  "botler.work.targets": { params: {}, result: { items: [] }, badParams: { id }, badResult: {} },
  "botler.work.route": {
    params: { ...mutation, binding: null },
    result,
    badParams: { id },
    badResult: {},
  },
  "botler.work.review": {
    params: {
      operationId: id,
      title: "Review",
      deadline: at,
      meetingIds: [
        id,
        "8352a50c-144c-43d7-988b-c112f66c8436",
        "9352a50c-144c-43d7-988b-c112f66c8436",
      ],
    },
    result,
    badParams: { id },
    badResult: {},
  },
  "botler.work.propose": {
    params: { text: "Track the OCR schedule" },
    result: { status: "proposed", fields, ambiguous: [] },
    badParams: { text: "" },
    badResult: { status: "uncertain" },
  },
  "botler.work.create": {
    params: { operationId: id, fields },
    result,
    badParams: { fields },
    badResult: {},
  },
  "botler.work.list": {
    params: { demo: false },
    result: { items: [item], activity: [], reminders: 0, demoAvailable: false, simulatedAt: null },
    badParams: { before: -1 },
    badResult: { reminders: -1 },
  },
  "botler.work.get": { params: { id }, result: detail, badParams: { id: "bad" }, badResult: {} },
  "botler.work.update": {
    params: { ...mutation, fields: { deadline: at } },
    result,
    badParams: { ...mutation, expectedVersion: 0 },
    badResult: {},
  },
  "botler.work.act": {
    params: { ...mutation, action: "wait" },
    result,
    badParams: { ...mutation, action: "send" },
    badResult: {},
  },
  "botler.work.revoke": {
    params: { ...mutation, grantId: id },
    result,
    badParams: mutation,
    badResult: {},
  },
  "botler.work.plan": {
    params: { text: "plan", history: [] },
    result: { answer: "ok" },
    badParams: {},
    badResult: {},
  },
  "botler.work.materials": {
    params: { kind: "project" },
    result: { items: [] },
    badParams: {},
    badResult: {},
  },
  "botler.work.addMaterial": {
    params: { id, kind: "meeting", title: "a", body: "abc" },
    result: { ok: true },
    badParams: {},
    badResult: {},
  },
  "botler.work.removeMaterial": {
    params: { id },
    result: { ok: true },
    badParams: {},
    badResult: {},
  },
  "botler.work.correct": {
    params: { ...mutation, grantId: id, text: "new" },
    result,
    badParams: {},
    badResult: {},
  },
  "botler.work.demo": {
    params: { language: "en" },
    result: { ok: true },
    badParams: { language: "es" },
    badResult: { ok: false },
  },
} satisfies {
  [K in Name]: {
    params: MethodParams[K];
    result: MethodResults[K];
    badParams: unknown;
    badResult: unknown;
  };
};

export const botlerEventCases = {
  "botler.work.changed": { payload: { id }, bad: { id: "invalid" } },
} satisfies {
  "botler.work.changed": { payload: EventPayloads["botler.work.changed"]; bad: unknown };
};
