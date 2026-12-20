import { resolve } from "../core/project.ts";
import { zh } from "../i18n/index.ts";
import type { Button, Draft, Scope, Task } from "../protocol/index.ts";
import { available } from "../protocol/index.ts";
import { safeLink } from "./files.ts";

export type Card = {
  text: string;
  links?: { label: string; url: string }[];
  buttons?: { label: string; value: Button }[];
  mention?: string;
};
export function interactive(card: Card) {
  const elements: unknown[] = [];
  if (card.mention && /^ou_[a-zA-Z0-9_-]+$/.test(card.mention))
    elements.push({ tag: "markdown", content: `<at id=${card.mention}></at>` });
  // Only a verified member id can create markup. All user and model content stays literal.
  elements.push({ tag: "div", text: { tag: "plain_text", content: card.text } });
  const actions = [
    ...(card.links ?? []).map(({ label, url }) => ({
      label,
      behavior: { type: "open_url", default_url: safeLink.parse(url) },
    })),
    ...(card.buttons ?? []).map(({ label, value }) => ({
      label,
      behavior: { type: "callback", value },
    })),
  ];
  for (let i = 0; i < actions.length; i += 4) {
    elements.push({
      tag: "column_set",
      flex_mode: "flow",
      columns: actions.slice(i, i + 4).map(({ label, behavior }) => ({
        tag: "column",
        width: "auto",
        elements: [
          {
            tag: "button",
            text: { tag: "plain_text", content: label },
            behaviors: [behavior],
          },
        ],
      })),
    });
  }
  return { schema: "2.0", config: { enable_forward: false, update_multi: true }, body: { elements } };
}
export function taskCard(item: Task, mention: boolean, reminder: boolean): Card {
  const { id, rev } = item;
  return {
    text: [
      (reminder ? "跟进 · " : "") + item.title,
      `${zh.status[item.status]} · ${item.assignee.name}${item.due ? ` · ${item.due}` : ""}`,
      item.obstacle,
      `${item.source.split(" · ")[0]} · ${id}`,
    ]
      .filter(Boolean)
      .join("\n"),
    mention: mention ? item.assignee.id : undefined,
    buttons: reminder
      ? []
      : available(item).map((action) => ({ label: zh.action[action], value: { id, rev, action } })),
  };
}
export function preview(d: Draft, s: Scope): Card {
  const p = d.proposal;
  const buttons: NonNullable<Card["buttons"]> = [];
  const add = (label: string, action: Button["action"], choice?: string) =>
    buttons.push({ label, value: { id: d.id, rev: d.rev, action, choice } });
  const lines = [`草稿 · ${d.id}`, p.title];
  if (p.type === "decision" || p.type === "archive") lines.push(`目标群 · ${s.name}`);
  if (p.type === "task") {
    const person = resolve(s.members, p.person);
    lines.push(
      `目标群 · ${s.name}`,
      `负责人 · ${person?.name ?? zh.chooseAgain}${p.due ? ` · ${p.due}` : " · 不设截止日期"}`,
    );
    if (!person)
      for (const m of s.members.slice(0, 10)) add(`${m.name} · ${m.id.slice(-4)}`, "edit", m.id);
    else {
      add(zh.save, "save");
      add(zh.saveSend, "notify");
    }
    add(zh.edit, "edit");
  } else if (p.type === "remind") {
    lines.push(`目标群 · ${s.name}`, `负责人 · ${p.person} · ${p.due ?? zh.noDue}`);
    add("确认提醒并 @", "notify");
  } else {
    if (p.type === "decision" && p.why) lines.push(p.why);
    add(p.type === "archive" ? zh.archiveConfirm : zh.saveDecision, "save");
    if (p.type === "decision") add(zh.edit, "edit");
  }
  lines.push(`${d.source} · ${d.shared ? zh.groupVisible : zh.private}`);
  add(zh.ignore, "ignore");
  return { text: lines.join("\n"), buttons };
}
