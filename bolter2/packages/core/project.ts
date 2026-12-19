import { randomUUID } from "node:crypto";
import {
  type Button,
  type Decision,
  type Draft,
  type Entry,
  type Member,
  Problem,
  type Scope,
  type Suggestion,
  type Task,
  type Transition,
  transition,
} from "../protocol/index.ts";
import { day, type Store, uid } from "./store.ts";

export interface Delivery {
  members(): Promise<Member[]>;
  sendTask(t: Task, uuid: string, reminder: boolean): Promise<string>;
  updateTask(t: Task): Promise<void>;
}

export function resolve(members: Member[], value: string) {
  const person = members.find((m) => m.id === value);
  if (person) return person;
  const matches = members.filter((m) => m.name === value);
  if (matches.length === 1) return matches[0];
}
const next: Record<Transition, Task["status"][]> = {
  claim: ["notified"],
  start: ["claimed", "blocked"],
  block: ["claimed", "active"],
  submit: ["active", "claimed"],
  accept: ["review"],
};
export function available(task: Task) {
  return transition.options.filter((a) => next[a].includes(task.status));
}
export function advance(
  item: Task,
  actor: string,
  owner: string,
  op: Transition,
  reason?: string,
): Task {
  if (actor !== (op === "accept" ? owner : item.assignee.id)) throw new Problem("denied");
  if (!next[op].includes(item.status)) throw new Problem("stale");
  const status = {
    claim: "claimed",
    start: "active",
    block: "blocked",
    submit: "review",
    accept: "done",
  } as const;
  return {
    ...item,
    status: status[op],
    rev: item.rev + 1,
    obstacle: op === "block" ? reason : undefined,
    dirty: true,
  };
}
export function sample(english: boolean): Scope {
  return {
    key: "example",
    name: english ? "Sample project" : "示例项目",
    owner: "me",
    group: "example",
    members: [
      { id: "me", name: english ? "Me" : "我" },
      { id: "m1", name: english ? "Lin" : "林若" },
      { id: "m2", name: english ? "Chen" : "陈屿" },
      { id: "m3", name: english ? "Zhou" : "周宁" },
    ],
  };
}
export class Project {
  constructor(
    readonly db: Store,
    readonly scope: Scope,
    readonly channel: Delivery | undefined,
  ) {}
  async refresh() {
    if (!this.scope.group || !this.scope.owner) throw new Problem("pairing");
    if (this.channel) this.scope.members = await this.channel.members();
    else if (this.scope.key !== "example") throw new Problem("network");
    if (!this.scope.members.some((m) => m.id === this.scope.owner)) throw new Problem("denied");
    return this.scope.members;
  }
  async member(actor: string) {
    const members = await this.refresh();
    if (!members.some((m) => m.id === actor)) throw new Problem("denied");
  }
  async commit(
    p: Suggestion,
    notify: boolean,
    source: string,
    shared: boolean,
    draft?: Draft,
  ): Promise<Entry> {
    const { owner, key } = this.scope;
    if (!owner || (draft && draft.author !== owner)) throw new Problem("denied");
    if (notify && p.type !== "task" && p.type !== "remind") throw new Problem("invalid");
    const members = await this.refresh();
    const item = this.db.transaction(() => {
      if (draft) {
        const fresh = this.db.preview(key, draft.id);
        if (!fresh || draft.rev !== fresh.rev || fresh.created < Date.now() - 1800000)
          throw new Problem("stale");
        this.db.discard(key, draft.id);
      }
      const common = {
        id: uid(),
        created: Date.now(),
        author: owner,
        title: p.title,
        source,
        rev: 1,
        shared,
      };
      const previous = "previous" in p && p.previous ? this.db.lookup(key, p.previous) : undefined;
      let record: Entry;
      if (p.type === "task") {
        const person = resolve(members, p.person);
        if (!person) throw new Problem("member");
        record = {
          ...common,
          type: "task",
          status: "pending",
          delivery: "none",
          due: p.due,
          assignee: person,
          uuid: randomUUID(),
        };
      } else if (p.type === "remind") {
        if (!notify || previous?.type !== "task" || previous.title !== p.title)
          throw new Problem("stale");
        return previous;
      } else {
        let version = 1;
        if (p.previous) {
          if (previous?.type !== "decision" || previous.archived || previous.shared !== shared)
            throw new Problem("stale");
          version = previous.version + 1;
          this.db.save(key, { ...previous, archived: true, rev: previous.rev + 1 });
        }
        record = {
          ...common,
          type: "decision",
          previous: p.previous,
          archived: p.type === "archive",
          version,
          why: p.type === "archive" ? "" : p.why,
        };
      }
      this.db.save(key, record);
      this.db.audit("save", record.id);
      return record;
    });
    if (notify && item.type === "task") return this.deliver(item, p.type === "remind");
    return item;
  }
  private async deliver(item: Task, reminder: boolean) {
    const key = this.scope.key;
    if (!this.scope.members.some((m) => m.id === item.assignee.id)) throw new Problem("member");
    const now = Date.now();
    if (reminder) {
      if (
        item.delivery !== "sent" ||
        item.status === "done" ||
        item.status === "review" ||
        item.reminder?.state === "unknown" ||
        item.reminder?.state === "sending" ||
        (item.reminder?.state === "sent" && now - item.reminder.at < 86400000)
      )
        throw new Problem("stale");
      item.reminder = {
        uuid: item.reminder?.state === "failed" ? item.reminder.uuid : randomUUID(),
        state: "sending",
        at: now,
      };
    } else {
      if (item.status !== "pending" || !["none", "failed"].includes(item.delivery))
        throw new Problem("stale");
      item.delivery = "sending";
    }
    item.rev++;
    this.db.transaction(() => {
      const saved = this.db.lookup(key, item.id);
      if (saved?.rev !== item.rev - 1) throw new Problem("stale");
      this.db.save(key, item);
      this.db.audit(reminder ? "remind" : "notify", item.id);
    });
    try {
      const uuid = reminder && item.reminder ? item.reminder.uuid : item.uuid;
      const message = this.channel
        ? await this.channel.sendTask(
            { ...item, status: reminder ? item.status : "notified" },
            uuid,
            reminder,
          )
        : uid();
      if (reminder && item.reminder) {
        item.reminder.state = "sent";
      } else {
        item.delivery = "sent";
        item.status = "notified";
        item.shared = true;
        item.message = message;
      }
    } catch (error) {
      const state = error instanceof Problem && error.code === "network" ? "failed" : "unknown";
      if (reminder && item.reminder) item.reminder.state = state;
      else item.delivery = state;
      this.db.save(key, item);
      throw new Problem(state === "failed" ? "network" : "unknown");
    }
    this.db.save(key, item);
    // A reminder has its own message but the original card remains actionable.
    if (reminder) await this.sync(item);
    return item;
  }
  async act(btn: Button, actor: string, origin?: string, reason?: string) {
    const { key, owner } = this.scope;
    if (!owner) throw new Problem("denied");
    await this.member(actor);
    const item = this.db.lookup(key, btn.id);
    if (item?.type !== "task" || item.rev !== btn.rev || (origin && item.message !== origin))
      throw new Problem("stale");
    if (btn.action === "notify" || btn.action === "remind" || btn.action === "refresh") {
      if (actor !== owner) throw new Problem("denied");
      if (btn.action === "refresh" && item.message) return this.sync(item);
      if (btn.action === "refresh") throw new Problem("invalid");
      return this.deliver(item, btn.action === "remind");
    }
    const updated = advance(item, actor, owner, transition.parse(btn.action), reason);
    this.db.transaction(() => {
      this.db.save(key, updated);
      this.db.audit(btn.action, item.id);
    });
    return this.sync(updated);
  }
  async sync(item: Task) {
    if (this.channel) {
      this.db.audit("update", item.id);
      try {
        await this.channel.updateTask(item);
      } catch {
        this.db.save(this.scope.key, { ...item, dirty: true });
        throw new Problem("sync");
      }
    }
    this.db.save(this.scope.key, { ...item, dirty: false });
    return item;
  }
  seed(english: boolean) {
    const { key, owner, members } = this.scope;
    if (key !== "example" || !owner || this.db.list(key, 1).length) return;
    const source = english ? "Example" : "示例",
      now = Date.now();
    const rows: [string, number, Task["status"], number?][] = english
      ? [
          ["Confirm the first delivery date", 2, "pending", 0],
          ["Review the sample photos", 1, "active", 1],
          ["Send the trial checklist", 3, "review"],
          ["Collect feedback from the pilot", 1, "done"],
        ]
      : [
          ["确认首批样机的交付日期", 2, "pending", 0],
          ["复核夜间拍摄的样片", 1, "active", 1],
          ["整理试用反馈清单", 3, "review"],
          ["约好下周的现场测试", 1, "done"],
        ];
    this.db.transaction(() => {
      for (const [i, [title, index, status, due]] of rows.entries()) {
        const person = members[index];
        if (!person) throw new Problem("member");
        const sent = status !== "pending";
        this.db.save(key, {
          type: "task",
          id: uid(),
          title,
          status,
          assignee: person,
          created: now - i * 3600000,
          author: owner,
          source,
          rev: 1,
          uuid: randomUUID(),
          delivery: sent ? "sent" : "none",
          message: sent ? uid() : undefined,
          shared: sent,
          due: due === undefined ? undefined : day(now + due * 86400000),
        });
      }
      const initial: Decision = {
        id: uid(),
        type: "decision",
        title: english ? "Test the first batch on site" : "首批样机先在现场试用",
        why: english
          ? "Check image quality under real lighting."
          : "先确认真实光照下的成像效果，再定下一批参数。",
        author: owner,
        created: now - 86400000,
        source,
        shared: true,
        rev: 1,
        version: 1,
        archived: false,
      };
      this.db.save(key, initial);
    });
  }
}
