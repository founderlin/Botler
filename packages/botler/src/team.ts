import { randomUUID } from "node:crypto";
import type {
  TeamCard,
  TeamConfig,
  TeamEvent,
  TeamGroup,
  TeamRoute,
  TeamView,
} from "@pibot/botler-contract";
import { teamEn, teamZh } from "@pibot/botler-contract/i18n";
import { historyWindow } from "@pibot/feishu-mcp";
import { teamPrompts } from "./prompts/team.ts";
import {
  type Copy,
  decisionText,
  draftCard,
  type Member,
  memberCard,
  taskCard,
  taskText,
  transitions,
} from "./team-cards.ts";
import {
  analysis,
  type Draft,
  type DraftBody,
  draftBody,
  localTime,
  type Task,
  type TeamStore,
} from "./team-store.ts";

interface TeamDeps {
  groups: () => TeamGroup[];
  model: () => string;
  english: () => boolean;
  analyze: (instruction: string, text: string, signal: AbortSignal) => Promise<unknown>;
  minutes: (source: string, signal: AbortSignal) => Promise<string | undefined>;
  audit: (name: string) => void;
  changed: () => void;
  warn: () => void;
}

export class TeamService {
  private lifetime = new AbortController();
  private active = 0;
  constructor(
    readonly store: TeamStore,
    private deps: TeamDeps,
  ) {}
  idle() {
    return !this.active;
  }
  stop() {
    this.lifetime.abort();
  }
  view(save?: TeamConfig, page = 0): TeamView {
    const groups = this.deps.groups();
    if (save) {
      if (save.group && !groups.some((g) => g.id === save.group)) throw Error("group_unavailable");
      this.store.configure(save);
      this.lifetime.abort();
      this.lifetime = new AbortController();
      this.deps.audit("configure");
      this.deps.changed();
    }
    const config = this.store.config();
    const t = this.deps.english() ? teamEn : teamZh;
    const scope = config.group;
    const visible = scope && groups.some((g) => g.id === scope);
    const decisions = visible ? this.store.decisions(scope, false, true, page) : [];
    const tasks = visible ? this.store.tasks(scope, false, "all", page) : [];
    return {
      config,
      groups,
      model: this.deps.model(),
      used: this.store.used(),
      more: decisions.length > 5 || tasks.length > 5,
      tasks: tasks.slice(0, 5).map((row) => taskText(t, row)),
      decisions: decisions.slice(0, 5).map((row) => decisionText(t, row)),
    };
  }
  async handle(e: TeamEvent, r: TeamRoute, cancel: AbortSignal) {
    if (
      this.store.config().group !== r.scope ||
      !r.current() ||
      !e.message ||
      !e.actor ||
      (e.chat !== r.group && (e.chat !== r.dm || e.actor !== r.owner)) ||
      (e.action ? !e.eventId : !e.mentioned)
    )
      return;
    const t = this.deps.english() ? teamEn : teamZh;
    if (!this.store.admit(r.scope, e.action ? "card:" + e.eventId : "message:" + e.message))
      return t.invalid;
    this.active++;
    try {
      const op = new TeamRequest(
        this.store,
        this.deps,
        t,
        e,
        r,
        AbortSignal.any([cancel, this.lifetime.signal, AbortSignal.timeout(75000)]),
      );
      return await op.run();
    } catch {
      this.deps.warn();
      return t.failed;
    } finally {
      this.active--;
      this.deps.changed();
    }
  }
}

class TeamRequest {
  private members: Member[] = [];
  constructor(
    private store: TeamStore,
    private deps: TeamDeps,
    private t: Copy,
    private e: TeamEvent,
    private r: TeamRoute,
    private signal: AbortSignal,
  ) {}
  private valid() {
    this.signal.throwIfAborted();
    if (!this.r.current() || this.store.config().group !== this.r.scope) throw Error("revoked");
  }
  private send(chat: string, card: TeamCard, key: string = randomUUID()) {
    this.valid();
    return this.r.send(chat, card, key, this.signal);
  }
  private async refresh() {
    this.deps.audit("members");
    this.members = await this.r.members(this.signal);
    this.valid();
    return this.members.some((m) => m.id === this.e.actor);
  }
  async run() {
    const { e, r, t } = this;
    try {
      if (!(await this.refresh())) {
        if (!e.action && e.actor === r.owner) await this.send(e.chat, { body: t.access });
        return t.access;
      }
    } catch {
      if (!e.action) await this.send(e.chat, { body: t.access });
      return t.access;
    }
    if (e.action) {
      const match = /^team:([a-f0-9]{12}):(\d+):([a-z]+)(?::([\w-]+))?$/.exec(e.action);
      if (!match?.[1] || !match[3]) return t.invalid;
      if (e.chat === r.group) return this.advance(match[1], match[3], Number(match[2]));
      const d = this.store.draft(r.scope, match[1]);
      if (!d || d.revision !== Number(match[2]) || d.card !== e.message) return t.invalid;
      const reply = await this.act(d, match[3], match[4]);
      if (reply) await this.send(r.dm, { body: reply });
      return reply;
    }
    const text = e.text.trim();
    const reply = await this.command(text);
    if (reply) await this.send(e.chat, { body: reply });
    return;
  }
  private async command(text: string) {
    const { e, r, t, store } = this;
    const group = e.chat === r.group;
    const query =
      /^(?:查(?:看|询)?\s*)?(当前决定|决定|原因|历史|决定历史|任务进展|任务|待接手|逾期|decisions|reasons|history|tasks|unclaimed|overdue)(?:\s+(\d{1,4}|[a-f0-9]{12}))?[？?]?$/i.exec(
        text,
      );
    if (query?.[1]) {
      const name = query[1],
        arg = query[2];
      const page = arg && arg.length < 5 ? Math.max(0, Number(arg) - 1) : 0;
      if (/决定|原因|历史|decisions|reasons|history/i.test(name)) {
        if (arg?.length === 12) {
          const d = store.decision(r.scope, arg);
          return d && (!group || d.shared) ? decisionText(t, d) : t.nothing;
        }
        const rows = store.decisions(r.scope, group, /历史|history/i.test(name), page);
        return this.page(
          rows.map((d) => decisionText(t, d)),
          name,
          page,
        );
      }
      if (arg?.length === 12) {
        const task = store.task(r.scope, arg);
        if (!task?.listed || (group && !task.shared)) return t.nothing;
        if (
          group &&
          task.state !== "pending" &&
          (e.actor === task.assignee || e.actor === r.owner)
        ) {
          const card = await this.send(r.group, taskCard(t, task));
          store.bindTask(task, card);
          return;
        }
        return taskText(t, task);
      }
      const filter = /待接手|unclaimed/i.test(name)
        ? "waiting"
        : /逾期|overdue/i.test(name)
          ? "late"
          : "all";
      return this.page(
        store.tasks(r.scope, group, filter, page).map((row) => taskText(t, row)),
        name,
        page,
      );
    }
    const block = /^(?:阻碍|block)\s+([a-f0-9]{12})\s+(.{1,300})$/i.exec(text);
    if (group && block?.[1]) return this.advance(block[1], "block", undefined, block[2]);
    if (e.actor !== r.owner) return t.disabled;
    const edit = /^(修改|成员|edit|members)\s+([a-f0-9]{12})(?:\s+(\S+)\s+(.{1,300}))?$/i.exec(
      text,
    );
    if (!group && edit?.[2]) {
      const d = store.draft(r.scope, edit[2]);
      if (!d || d.body.follow || d.body.expire) return t.invalid;
      if (/^(成员|members)$/i.test(edit[1] ?? "")) return this.pick(d, 0);
      const fields: Record<string, string> = {
        主题: "topic",
        决定: "decision",
        原因: "reason",
        交付: "deliverable",
        截止: "due",
        待定: "pending",
        讨论: "summary",
      };
      const key = fields[edit[3] ?? ""] ?? edit[3];
      if (!key || !Object.values(fields).includes(key)) return t.badEdit;
      const b = draftBody.safeParse({
        ...d.body,
        [key]: edit[4] === "-" ? (key === "due" ? null : "") : edit[4],
        notify: false,
      });
      if (!b.success) return t.badEdit;
      return this.preview(b.data, d);
    }
    const follow = /^(?:通知|重试|提醒|跟进|notify|retry|remind)\s+([a-f0-9]{12})$/i.exec(text);
    if (!group && follow?.[1]) {
      const task = store.task(r.scope, follow[1]);
      if (!task || task.state === "done") return t.invalid;
      const delivery = store.delivery(task);
      if (delivery === "unknown") return t.unknown;
      if (
        delivery === "sending" ||
        delivery === "sent" ||
        (/^(?:重试|retry)/i.test(text) && delivery !== "failed") ||
        (/^(?:通知|notify)/i.test(text) && task.state !== "pending") ||
        (!task.listed && task.state !== "pending")
      )
        return t.already;
      if (!this.members.some((m) => m.id === task.assignee)) return t.stale;
      return this.preview({
        ...this.blank(),
        assignee: task.assignee,
        picked: true,
        name: task.name,
        deliverable: task.deliverable,
        due: task.due,
        source: task.source,
        shared: !!task.source_shared,
        follow: task.id,
        expected: task.revision,
        notify: true,
      });
    }
    const revise = /^(替代|失效|replace|invalidate)\s+([a-f0-9]{12})(?:\s+(.{1,300}))?$/i.exec(
      text,
    );
    if (revise?.[2]) {
      const prior = store.decision(r.scope, revise[2]);
      if (!prior || prior.invalidated || group !== !!prior.shared) return t.invalid;
      const expire = /失效|invalidate/i.test(revise[1] ?? "");
      return this.preview({
        ...this.blank(),
        topic: prior.topic,
        decision: expire ? prior.decision : (revise[3] ?? ""),
        reason: expire ? prior.reason : "",
        remember: true,
        expire,
        replaces: prior.id,
      });
    }
    if (
      /^(?:修改|成员|通知|重试|提醒|跟进|失效|替代|edit |members |notify |retry |remind |invalidate |replace )/i.test(
        text,
      )
    )
      return t.invalid;
    return this.extract(text);
  }
  private page(rows: string[], name: string, page: number) {
    if (!rows.length) return this.t.nothing;
    return (
      rows.slice(0, 5).join("\n\n") +
      (rows.length > 5 ? "\n" + this.t.more + " · " + name + " " + (page + 2) : "")
    );
  }
  private blank(): DraftBody {
    const shared = this.e.chat === this.r.group;
    return {
      summary: "",
      pending: "",
      topic: "",
      decision: "",
      reason: "",
      name: "",
      deliverable: "",
      due: null,
      assignee: "",
      picked: false,
      source: (shared ? this.t.groupSource : this.t.dm) + " · " + this.e.message,
      shared,
      remember: false,
      create: false,
      notify: false,
      replaces: "",
      expire: false,
      follow: "",
      expected: 0,
    };
  }
  private async extract(text: string) {
    const { e, r, t, store, deps } = this;
    const b = this.blank();
    const minutes = /^(?:提取妙记|妙记|minutes)\s+(\S{1,1024})$/i.exec(text)?.[1];
    const summary = /^(?:请)?(?:整理|总结|回顾|提取讨论|summari[sz]e|recap)/i.test(text);
    if (
      !minutes &&
      !summary &&
      !/(?:派任务|交给|负责|安排|请.{1,20}(?:做|交|给|提供|处理|提交)|让.{1,20}(?:做|交|给|提供|处理|提交)|assign\b|delegate\b)/i.test(
        text,
      )
    )
      return t.help;
    if (minutes && b.shared) return t.minutes;
    if (!deps.model()) return t.login;
    const config = store.config();
    if (store.used() >= config.daily) return t.limit;
    let input: unknown = text.slice(0, 2000);
    if (minutes) {
      deps.audit("minutes");
      const body = await deps.minutes(minutes, this.signal).catch(() => undefined);
      if (!body) return t.minutes;
      b.source +=
        " · " +
        t.minutesSource +
        " " +
        minutes.split(/[?#]/)[0] +
        (body.length > 8000 ? " · " + t.truncated : "");
      input = body.slice(0, 8000);
    } else if (summary) {
      const now = Date.now();
      // Remove the clocks before parsing dates, or "09:30-10:00" looks like 30 October.
      const clock = /\b([01]\d|2[0-3]):([0-5]\d)\s*[-~至到]\s*([01]\d|2[0-3]):([0-5]\d)\b/.exec(
        text,
      );
      const window = historyWindow(
        "总结本群讨论 " + (clock ? text.replace(clock[0], "") : text),
        undefined,
        now,
      );
      if (!window) return t.unavailable;
      if (typeof window === "object") {
        const hours = /(?:最近|过去|last)\s*(\d{1,3})\s*(?:小时|hours?)/i.exec(text);

        if (hours) {
          if (!Number(hours[1]) || window.start !== undefined || text.includes(":")) return t.range;
          window.start = window.end - Number(hours[1]) * 3600;
        } else if (clock && window.start !== undefined) {
          const midnight = window.start;
          window.start = midnight + Number(clock[1]) * 3600 + Number(clock[2]) * 60;
          window.end = Math.min(
            window.end,
            midnight + Number(clock[3]) * 3600 + Number(clock[4]) * 60,
          );
          if (window.start >= window.end) return t.range;
        } else if (/[：:]|\d+点/.test(text)) return t.range;
      }
      if (
        typeof window === "string" ||
        !window.start ||
        window.start < Math.floor(now / 1000) - 604800
      )
        return t.range;
      deps.audit("history");
      const history = await r
        .history({ start: window.start, end: window.end, omit: e.message }, this.signal)
        .catch(() => undefined);
      if (!history?.rows.length) return t.history;
      const rows = history.rows.slice(-config.messages);
      const size = Math.floor(8000 / rows.length);
      const limited =
        history.limited ||
        rows.length < history.rows.length ||
        rows.some((row) => row.text.length > size);
      input = rows.map((row) => ({ ...row, text: row.text.slice(0, size) }));
      b.source +=
        " · " +
        localTime(window.start * 1000) +
        " → " +
        localTime(window.end * 1000) +
        " · " +
        rows.length +
        (limited ? " · " + t.truncated : "");
    }
    this.valid();
    if (!store.charge()) return t.limit;
    deps.audit("codex");
    const signal = AbortSignal.any([this.signal, AbortSignal.timeout(21000)]);
    let result: ReturnType<typeof analysis.parse>;
    try {
      result = analysis.parse(
        await deps.analyze(
          teamPrompts.extract,
          JSON.stringify({ now: localTime(), input }),
          signal,
        ),
      );
      signal.throwIfAborted();
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (signal.aborted || /aborted|timeout/i.test(code)) return t.timeout;
      if (/quota|rate_limited|billing/.test(code)) return t.quota;
      if (/auth|chatgpt|no_model|subscription|secrets/.test(code)) return t.login;
      return t.badModel;
    }
    this.valid();
    const { tasks, ...fields } = result;
    const entries = tasks.length ? tasks : [{ name: "", deliverable: "", due: null }];
    for (const [i, item] of entries.entries()) {
      const matches = this.members.filter((m) => m.name === item.name.replace(/^@/, ""));
      const person = matches.length === 1 ? matches[0] : undefined;
      await this.preview({
        ...b,
        ...(i === 0 ? fields : {}),
        ...item,
        assignee: person?.id ?? "",
        name: person?.name ?? item.name,
        create: !!item.deliverable,
        remember: i === 0 && !!fields.decision,
      });
    }
    return b.shared ? t.preview : undefined;
  }
  private async preview(body: DraftBody, old?: Draft) {
    this.valid();
    const d = this.store.save(this.r.scope, body, old);
    if (!d) return this.t.invalid;
    const id = await this.send(this.r.dm, draftCard(this.t, d, this.r.label));
    this.store.bind(d, id);
    return;
  }
  private async pick(d: Draft, page: number) {
    const updated = this.store.save(this.r.scope, { ...d.body, notify: false }, d);
    if (!updated) return this.t.invalid;
    this.store.bind(
      updated,
      await this.send(this.r.dm, memberCard(this.t, updated, this.members, page)),
    );
    return;
  }
  private async act(d: Draft, op: string, arg?: string) {
    const { t, r, store } = this;
    const b = d.body;
    if (op === "ignore") return store.remove(r.scope, d) ? t.ignored : t.invalid;
    if (op === "confirm") {
      if (
        !(b.remember || b.create || b.notify) ||
        (b.remember && !b.decision) ||
        ((b.create || b.notify) && !b.deliverable)
      )
        return t.noSelection;
      if (
        (b.create || b.notify) &&
        (!this.members.some((m) => m.id === b.assignee && m.name === b.name) ||
          (!b.picked && this.members.filter((m) => m.name === b.name).length !== 1))
      ) {
        if (b.follow) return t.stale;
        await this.pick(d, 0);
        return t.noAccess;
      }
      this.valid();
      const result = store.confirm(r.scope, d, r.owner);
      if (!result) return t.invalid;
      this.deps.audit("confirm");
      const status = b.notify && result.task ? await this.deliver(result.task) : "";
      return [t.saved, result.decision, result.task?.id, status].filter(Boolean).join(" · ");
    }
    if (b.follow || b.expire) return t.invalid;
    if (op === "members") return this.pick(d, Number(arg ?? 0));
    if (op === "edit") return t.editHint + "\n" + d.id;
    if (op === "pick") {
      const m = this.members.find((m) => m.id === arg);
      if (!m) return t.noAccess;
      return this.preview({ ...b, assignee: m.id, name: m.name, picked: true, notify: false }, d);
    }
    if (op === "save" && !b.replaces) return this.preview({ ...b, remember: !b.remember }, d);
    if (op === "create") return this.preview({ ...b, create: !b.create }, d);
    if (op === "notify") return this.preview({ ...b, notify: !b.notify }, d);
    return t.invalid;
  }
  private async deliver(task: Task) {
    const { t, r, store } = this;
    const key = store.claim(task);
    if (!key) return t.already;
    const initial = task.state === "pending";
    const outgoing: Task = {
      ...task,
      state: initial ? "notified" : task.state,
      revision: task.revision + Number(initial),
    };
    let receipt: string;
    try {
      receipt = await this.send(r.group, taskCard(t, outgoing, true, !initial), key);
    } catch (error) {
      const failed =
        error instanceof Error &&
        /^channel_(permission_missing|credentials_invalid|rate_limited|app_not_published)$/.test(
          error.message,
        );
      store.receipt(task, key, failed ? "failed" : "unknown");
      return failed ? t.retry : t.unknown;
    }
    store.receipt(task, key, "sent", receipt);
    return t.sent;
  }
  private async advance(id: string, action: string, revision?: number, obstacle = "") {
    const { t, e, r, store } = this;
    const task = store.task(r.scope, id);
    if (
      !task?.listed ||
      !task.shared ||
      (revision !== undefined && (task.card !== e.message || task.revision !== revision)) ||
      e.actor !== (action === "accept" ? r.owner : task.assignee)
    )
      return t.invalid;
    const next =
      action === "block" && task.state === "blocked" && obstacle
        ? "blocked"
        : transitions[task.state]?.[action];
    if (typeof next !== "string" || !store.transition(task, next, obstacle)) return t.invalid;
    this.deps.audit("transition");
    const updated = store.task(r.scope, id);
    if (updated) store.bindTask(updated, await this.send(r.group, taskCard(t, updated)));
    return;
  }
}
