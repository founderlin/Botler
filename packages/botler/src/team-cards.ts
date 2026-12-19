import type { TeamCard, TeamState } from "@pibot/botler-contract";
import type { teamZh } from "@pibot/botler-contract/i18n";
import type { Decision, Draft, Task } from "./team-store.ts";

export type Copy = typeof teamZh;
export type Member = { id: string; name: string };
export function decisionText(t: Copy, d: Decision) {
  return [
    d.topic + " · v" + d.version + " · " + d.id + " · " + (d.shared ? t.shared : t.private),
    d.decision,
    t.reason + " · " + (d.reason || "—"),
    t.source + " · " + d.source,
    t.author + " · " + d.author + " · " + d.confirmed,
    d.previous ? t.replaces + " " + d.previous : "",
    d.invalidated
      ? t.cancelled + " " + d.invalidated + (d.successor ? " → " + d.successor : "")
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}
export function taskText(t: Copy, row: Task) {
  return [
    row.id + " · " + t[row.state] + " · " + row.name,
    row.deliverable,
    t.due + " · " + (row.due ?? t.noDue),
    row.obstacle,
    row.delivery === "unknown" ? t.unknown : row.delivery === "failed" ? t.retry : "",
  ]
    .filter(Boolean)
    .join("\n");
}
export function draftCard(t: Copy, d: Draft, label: string): TeamCard {
  const b = d.body;
  const button = (action: string, label: string, on?: boolean) => ({
    label: (on === undefined ? "" : on ? "☑ " : "☐ ") + label,
    data: "team:" + d.id + ":" + d.revision + ":" + action,
  });
  const lines = [
    t.draft + " · " + d.id,
    t.group + " · " + label,
    t.source + " · " + b.source,
    b.follow ? t.follow + " " + b.follow : "",
    b.summary ? t.discussion + " · " + b.summary : "",
    b.pending ? t.pendingItems + " · " + b.pending : "",
    b.topic ? t.topic + " · " + b.topic : "",
    b.decision
      ? t.decision + " · " + b.decision + " (" + (b.shared ? t.shared : t.private) + ")"
      : "",
    b.reason ? t.reason + " · " + b.reason : "",
    b.replaces ? (b.expire ? t.expire : t.replaces) + " " + b.replaces : "",
    b.expire ? "" : t.assignee + " · " + (b.assignee ? b.name + " · " + b.assignee : t.select),
    b.expire ? "" : t.deliverable + " · " + (b.deliverable || "—"),
    b.expire ? "" : t.due + " · " + (b.due ?? t.noDue),
    b.notify && !b.shared ? t.privateSource : "",
  ];
  const buttons = [
    ...(!b.follow && !b.expire
      ? [
          [
            button("save", t.save, b.remember),
            button("create", t.create, b.create),
            button("notify", t.notify, b.notify),
          ],
          [button("edit", t.edit), button("members", t.choose)],
        ]
      : []),
    [
      button("confirm", b.notify ? t.confirm + " " + t.notify : t.confirm),
      button("ignore", t.ignore),
    ],
  ];
  return { body: lines.filter(Boolean).join("\n"), buttons };
}
export function memberCard(t: Copy, d: Draft, list: Member[], page: number): TeamCard {
  const data = "team:" + d.id + ":" + d.revision + ":";
  const rows = list
    .slice(page * 10, page * 10 + 10)
    .map((m) => [{ label: m.name.slice(0, 30) + " · " + m.id, data: data + "pick:" + m.id }]);
  if (list.length > page * 10 + 10)
    rows.push([{ label: t.next, data: data + "members:" + (page + 1) }]);
  return { body: t.choose + " · " + d.id, buttons: rows };
}
export const transitions: Partial<Record<TeamState, Record<string, TeamState>>> = {
  notified: { claim: "claimed", block: "blocked" },
  claimed: { start: "working", block: "blocked", finish: "review" },
  working: { block: "blocked", finish: "review" },
  blocked: { start: "working", finish: "review" },
  review: { accept: "done" },
};
export function taskCard(t: Copy, row: Task, notify = false, follow = false): TeamCard {
  const actions = Object.keys(transitions[row.state] ?? {});
  return {
    body: [
      follow ? t.follow : "",
      row.listed ? taskText(t, row) : row.deliverable + " · " + (row.due ?? t.noDue),
      t.source + " · " + (row.source_shared ? row.source : t.dm + " · " + row.id),
      row.listed ? t.actionHint : "",
    ]
      .filter(Boolean)
      .join("\n"),
    ...(notify ? { mention: row.assignee } : {}),
    ...(row.listed && actions.length
      ? {
          buttons: [
            actions.map((a) => ({
              label: t[a as keyof Copy],
              data: "team:" + row.id + ":" + row.revision + ":" + a,
            })),
          ],
        }
      : {}),
  };
}
