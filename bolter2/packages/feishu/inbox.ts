import { randomInt } from "node:crypto";
import { z } from "zod";
import type { Analysis } from "../agent/index.ts";
import { Project, resolve } from "../core/project.ts";
import { day, type Store, uid } from "../core/store.ts";
import { zh } from "../i18n/index.ts";
import {
  codeOf,
  type Draft,
  type Entry,
  Problem,
  projectLabels,
  projects,
  type Scope,
  type Suggestion,
  scope,
  suggestion,
} from "../protocol/index.ts";
import type { Channel, Inbound } from "./adapter.ts";
import { type Card, preview } from "./cards.ts";
import { Feedback } from "./feedback.ts";
import { offerFiles, ownsOffer, type SaveFile, takeFile } from "./file-actions.ts";
import { fileRequest } from "./file-request.ts";
import { discussionWindow, participantQuery, participationText } from "./participants.ts";
import {
  asksAboutDiscussion,
  draftRequest,
  groupReply,
  inputOnly,
  isQuestion,
  recordQuery,
} from "./questions.ts";
import { bindingCommand } from "./setup.ts";

const challenge = z.object({ id: z.string(), message: z.string(), expires: z.number() });

type Analyze = (lines: string[]) => Promise<Analysis>;
type Answer = (question: string, lines: string[]) => Promise<string>;
const help =
  "可查询「任务」「待接手」「逾期」「决定」「历史」。\n群里 @ 我，答案留在本群。绑定者可提问、整理讨论、派任务。\n发送「总结群聊」默认回顾过去 3 天，也可以问「昨天大家讨论了什么？」。";
const privateHelp =
  "私聊默认只回复你。要公开答复，请发「在群里回答：问题」。发送「项目群」查看和切换项目。可问「最近的视频在哪儿？」或发「找文件 关键词」「找图片」「找云文档」「找链接」「找消息 关键词」。";
function show(entry: Entry) {
  const info =
    entry.type === "task"
      ? [entry.assignee.name, zh.status[entry.status], entry.due, entry.obstacle]
      : [
          entry.why,
          `v${entry.version}`,
          entry.archived ? "已失效" : undefined,
          entry.previous ? `前版 ${entry.previous}` : undefined,
          day(entry.created),
        ];
  return [entry.title, ...info, entry.id].filter(Boolean).join(" · ");
}
export class Pairing {
  private pin?: { text: string; expires: number; tries: number };
  create() {
    this.pin = {
      text: String(randomInt(100000000)).padStart(8, "0"),
      expires: Date.now() + 600000,
      tries: 0,
    };
  }
  get current() {
    if (this.pin && this.pin.expires > Date.now() && this.pin.tries < 8) return this.pin.text;
    return undefined;
  }
  verify(text: string) {
    const expected = this.current;
    if (!expected || !this.pin) return false;
    this.pin.tries++;
    if (text !== bindingCommand(expected)) return false;
    this.pin = undefined;
    return true;
  }
}
export class Inbox {
  readonly project: Project;
  constructor(
    private db: Store,
    private scope: Scope,
    private channel: Channel,
    private pairing: Pairing,
    private analyze: Analyze,
    private answer: Answer,
    private changed: () => void,
    private projectNumber?: number,
    private feedback?: Feedback,
    private storeFile?: SaveFile,
  ) {
    this.project = new Project(db, scope, channel);
  }
  private async send(chat: string, card: Card) {
    if (chat === this.scope.dm && this.projectNumber)
      card = { ...card, text: `${this.projectNumber} · ${this.scope.name}\n${card.text}` };
    this.db.audit("reply", chat);
    const message = await this.feedback?.answer(chat, card);
    if (message) return message;
    return this.channel.post(chat, card);
  }
  private async checkCard() {
    const s = this.scope;
    if (!s.dm) throw new Problem("denied");
    const id = uid();
    const message = await this.send(s.dm, {
      text: [zh.verifyHint, !s.group && zh.selectGroup].filter(Boolean).join("\n"),
      buttons: [{ label: zh.verifyCard, value: { action: "verifyCard", id, rev: 1 } }],
    });
    this.db.put(`verify:${s.key}`, { id, message, expires: Date.now() + 600000 });
    s.cardVerifiedAt = undefined;
    this.changed();
  }
  private async draft(proposal: Suggestion, shared: boolean, source: string, existing?: Draft) {
    const { owner, dm, key } = this.scope;
    if (!dm || !owner) throw new Problem("denied");
    const d: Draft = {
      proposal: suggestion.parse(proposal),
      source,
      shared,
      id: existing?.id ?? uid(),
      created: existing?.created ?? Date.now(),
      author: owner,
      rev: (existing?.rev ?? 0) + 1,
      chat: dm,
    };
    if (d.proposal.type === "task") {
      const person = resolve(this.scope.members, d.proposal.person);
      if (person) d.proposal.person = person.id;
    }
    d.card = await this.send(dm, preview(d, this.scope));
    this.db.stage(key, d);
  }
  private async click(e: Inbound) {
    const { key, group, owner, dm } = this.scope;
    const b = e.action;
    if (!b) return;
    if (e.chat === group) {
      if (!["claim", "start", "block", "submit", "accept"].includes(b.action))
        throw new Problem("denied");
      await this.project.act(b, e.actor, e.message);
      return;
    }
    if (e.actor !== owner || e.chat !== dm) throw new Problem("denied");
    if (b.action === "forwardFile" || b.action === "saveFile") {
      const result = await takeFile(this.db, this.channel, this.scope, b, e.message, this.storeFile);
      if (result) await this.send(dm, { text: result });
      return;
    }
    const d = this.db.preview(key, b.id);
    if (!d || d.author !== owner || d.chat !== dm || d.rev !== b.rev || d.card !== e.message)
      throw new Problem("stale");
    if (b.action === "ignore") {
      this.db.discard(key, d.id);
      return this.send(dm, { text: "已忽略。" });
    }
    if (b.action === "edit") {
      if (b.choice && d.proposal.type === "task") {
        if (!this.scope.members.some((m) => m.id === b.choice)) throw new Problem("member");
        return this.draft({ ...d.proposal, person: b.choice }, d.shared, d.source, d);
      }
      const hint = d.proposal.type === "task" ? "新交付要求｜姓名｜2026-12-31" : "新决定｜原因";
      return this.send(dm, { text: `私聊发送「修改 ${d.id} ${hint}」。日期可省略。` });
    }
    if (!["save", "notify"].includes(b.action)) throw new Problem("denied");
    const proposal = d.proposal;
    if (proposal.type === "task" && !this.scope.members.some((m) => m.id === proposal.person)) {
      return this.draft({ ...proposal, person: "" }, d.shared, d.source, d);
    }
    const item = await this.project.commit(d.proposal, b.action === "notify", d.source, d.shared, d);
    return this.send(dm, { text: `${b.action === "notify" ? "已通知" : "已保存"} · ${show(item)}` });
  }
  async receive(e: Inbound, queue: (job: () => Promise<void>) => Promise<void> = (job) => job()) {
    const s = this.scope;
    this.db.clean();
    if (this.db.seen(s.key, e.event)) return;
    const bound = e.private
      ? e.chat === s.dm && e.actor === s.owner
      : projects(s).some((p) => p.group === e.chat);
    const feedback =
      !e.action && bound && s.owner && s.group
        ? new Feedback(this.db, this.channel, s.key, e)
        : undefined;
    // The paired owner can receive a receipt even while an earlier request is
    // waiting on the model. Other senders first need a fresh membership check.
    if (e.actor === s.owner) feedback?.acknowledge();
    return queue(async () => {
      try {
        await this.route(e, feedback);
      } finally {
        await feedback?.close();
      }
    });
  }
  // A bot invitation alone grants no project access. Only the paired owner
  // gets setup instructions, scoped to this chat and this exact card.
  private async setupGroup(e: Inbound, dm: string, bind: boolean, known?: Scope) {
    const s = this.scope;
    const key = `linkGroup:${s.key}:${e.chat}`;
    if (e.action) {
      const offer = this.db.get(key, challenge);
      if (
        known ||
        !offer ||
        offer.expires <= Date.now() ||
        offer.id !== e.action.id ||
        e.action.rev !== 1 ||
        offer.message !== e.message
      )
        return;
    } else if (!bind) {
      const id = uid();
      const message = await this.send(e.chat, {
        text: zh.groupWelcome,
        buttons: [{ label: zh.linkGroup, value: { action: "linkGroup", id, rev: 1 } }],
      });
      this.db.put(key, { id, message, expires: Date.now() + 600000 });
      return;
    }
    try {
      const info = await this.channel.groupInfo(e.chat);
      if (!info.members.some((m) => m.id === s.owner)) throw new Problem("denied");
      const child = scope.parse({
        ...info,
        group: e.chat,
        key: uid(),
        owner: s.owner,
        dm,
        bot: s.bot,
        cardVerifiedAt: s.cardVerifiedAt,
      });
      this.db.transaction(() => {
        if (known) Object.assign(known, info);
        else if (!s.group) Object.assign(s, info, { group: e.chat });
        else s.additional = [...(s.additional ?? []), child];
        this.db.put(key, undefined);
        this.db.audit("link-group", e.chat);
        this.changed();
      });
    } catch (error) {
      await this.send(dm, { text: zh.errors[codeOf(error)] });
      await this.send(e.chat, { text: zh.groupDenied });
      throw error;
    }
    const result = { text: known ? zh.groupKnown : zh.groupLinked };
    if (e.action) {
      this.db.audit("group-confirmation", e.chat);
      try {
        await this.channel.replace(e.message, result);
        return;
      } catch (error) {
        const code = codeOf(error);
        if (code === "unknown" || code === "timeout") throw error;
        // An explicit rejection leaves the old card visible. Confirm in the same group.
      }
    }
    return this.send(e.chat, result);
  }
  private async route(e: Inbound, feedback?: Feedback) {
    const s = this.scope;
    if (!s.owner) {
      if (!e.private || e.action || !e.text.startsWith("绑定 ") || !this.pairing.verify(e.text)) return;
      s.owner = e.actor;
      s.dm = e.chat;
      this.changed();
      return this.checkCard();
    }
    const personal = e.chat === s.dm && e.actor === s.owner;
    if (e.action?.action === "verifyCard") {
      if (!personal || e.action.rev !== 1) return;
      const key = `verify:${s.key}`;
      const current = this.db.get(key, challenge);
      if (
        !current ||
        current.expires <= Date.now() ||
        current.id !== e.action.id ||
        current.message !== e.message
      )
        return;
      this.db.transaction(() => {
        this.db.put(key, undefined);
        this.db.audit("verified-card", s.key);
        s.cardVerifiedAt = Date.now();
        this.changed();
      });
      await this.send(e.chat, { text: zh.verified });
      return;
    }
    const bind =
      !e.action && /^(?:请)?(?:(?:把|将)(?:本群|这个群|当前群))?设(?:置)?为项目群[。！!]?$/.test(e.text);
    if (personal && e.private && bind) return this.send(e.chat, { text: zh.selectGroup });
    if (personal && e.private && !e.action && e.text === "检查连接") return this.checkCard();
    const groups = projects(s);
    const known = groups.find((p) => p.group === e.chat);
    if (e.action?.action === "linkGroup" || (!e.private && (bind || (!e.action && !known)))) {
      if (e.actor !== s.owner || !s.dm || e.private || e.chat === s.dm) return;
      return this.setupGroup(e, s.dm, bind, known);
    }
    if (!s.group) {
      if (personal && e.private && !e.action) return this.send(e.chat, { text: zh.selectGroup });
      return;
    }
    const directed =
      personal && e.private && !e.action ? groupReply(e.text, groups, s.privateKey) : undefined;
    let target = known;
    // A named private search selects a project for just this question.
    const named =
      personal && e.private && !e.action ? /^「([^」]{1,120})」\s*(.+)$/.exec(e.text) : undefined;
    if (directed) {
      if (!directed.project)
        return this.send(e.chat, {
          text: "没有确定唯一的目标群，未发送。请先发「项目群」查看编号，再用「切换项目群 2」指定项目。",
        });
      target = directed.project;
    } else if (personal) {
      target = groups.find((p) => p.key === s.privateKey) ?? s;
      if (e.private && !e.action && /^(项目群$|切换项目群(?:\s|$))/.test(e.text)) {
        const arg = e.text.slice("切换项目群".length).trim();
        const labels = projectLabels(s);
        if (arg) {
          const choices = labels.filter((p) =>
            /^\d+$/.test(arg) ? String(p.number) === arg : p.name === arg,
          );
          const next = groups.find((p) => choices.length === 1 && p.key === choices[0]?.key);
          if (next) {
            try {
              await new Project(this.db, next, this.channel).member(e.actor);
            } catch (error) {
              return this.send(e.chat, { text: zh.errors[codeOf(error)] });
            }
            s.privateKey = next.key;
            this.changed();
            return this.send(e.chat, { text: `私聊已切换到 ${choices[0]?.number} · ${next.name}。` });
          }
        }
        return this.send(e.chat, {
          text: [
            arg ? "未找到唯一项目，请按序号选择。" : "已绑定项目群",
            ...labels.map((p) => `${p.number} · ${p.name}${p.key === target?.key ? "（当前）" : ""}`),
            "发送「切换项目群 序号」",
          ].join("\n"),
        });
      }
      if (named?.[2] && fileRequest(named[2])) {
        const choices = groups.filter((p) => p.name === named[1]);
        if (choices.length !== 1) return this.send(e.chat, { text: zh.unknownProject });
        target = choices[0];
        e = { ...e, text: named[2] };
      }
      // An outstanding private card belongs to its original project even after a switch.
      const draftId = e.action?.id ?? /^修改\s+(\w+)\s/.exec(e.text)?.[1];
      if (draftId) {
        const matches = groups.filter((p) => {
          if (e.action?.action === "saveFile" || e.action?.action === "forwardFile")
            return ownsOffer(this.db, p, draftId, e.message);
          const d = this.db.preview(p.key, draftId);
          return d && (!e.action || d.card === e.message);
        });
        if (matches.length !== 1) return this.send(e.chat, { text: zh.errors.stale });
        target = matches[0];
      }
    }
    if (!target) return;
    const inbox = new Inbox(
      this.db,
      target,
      this.channel,
      this.pairing,
      this.analyze,
      this.answer,
      this.changed,
      groups.length === 1 ? undefined : groups.indexOf(target) + 1,
      feedback,
      this.storeFile,
    );
    return inbox.handle(e, personal, directed?.question);
  }
  private async handle(e: Inbound, personal: boolean, publicQuestion?: string) {
    const s = this.scope;
    if (!s.group || (!personal && e.chat !== s.group)) return;
    if (!e.action && e.private !== personal) return;
    try {
      await this.project.member(e.actor);
      if (e.action) {
        await this.click(e);
        return;
      }
      this.feedback?.acknowledge();
      // A public answer must use the group's visibility rules even if asked privately.
      const chat = publicQuestion ? s.group : e.chat;
      const text = publicQuestion ?? e.text;
      const query = e.actor === s.owner && !e.person ? fileRequest(text) : undefined;
      if (query) {
        if ("hint" in query) {
          await this.send(e.chat, { text: query.hint });
          return;
        }
        this.feedback?.wait(zh.findingFiles);
        await offerFiles(
          this.db,
          this.channel,
          s,
          (chat, card) => this.send(chat, card),
          chat,
          e.message,
          query,
          !!this.storeFile,
        );
        return;
      }
      const answer = await this.question(text, e, chat === s.group, Boolean(publicQuestion));
      if (answer !== undefined) {
        await this.send(chat, { text: answer });
        return;
      }
      if (publicQuestion) {
        await this.send(e.chat, { text: "只有问题的答案可以直接回群。请在私聊预览并确认任务或决定。" });
        return;
      }
      await this.message(e, personal);
    } catch (err) {
      const code = codeOf(err);
      if (code === "unknown") throw err;
      if (personal) return this.send(e.chat, { text: zh.errors[code] });
      if (e.action) {
        if (e.actor === s.owner && s.dm) return this.send(s.dm, { text: zh.errors[code] });
        if (code !== "denied" && code !== "stale") throw err;
        return;
      }
      if (code === "denied" && e.actor !== s.owner) return;
      if (code === "deliveryPermission") throw err;
      const safe = ["history", "timeout", "output", "invalid", "missing", "member", "denied"].includes(
        code,
      );
      return this.send(e.chat, {
        text: safe ? zh.errors[code] : "暂时无法回答，请项目负责人在 Bolter 中检查连接和用量。",
      });
    }
  }
  private async question(text: string, e: Inbound, inGroup: boolean, directed: boolean) {
    const { group, key, owner, members } = this.scope;
    if (!group) throw new Problem("pairing");
    if (!text || /^(?:帮助|你好|你是谁|你能做什么|你能干什么|怎么用|有什么功能)[？?！!。]?$/.test(text))
      return inGroup ? help : [help, privateHelp].join("\n");
    const query = recordQuery(text);
    if (query) {
      const { kind: q, keyword } = query;
      const isTask = q === "任务" || q === "待接手" || q === "逾期";
      const kind = isTask ? "task" : "decision";
      const filter =
        q === "待接手"
          ? "waiting"
          : q === "逾期"
            ? "late"
            : q === "决定" || q === "当前决定"
              ? "current"
              : "all";
      const rows = this.db
        .list(key, keyword ? 100 : 12, 0, kind, inGroup, filter)
        .filter((v) => !keyword || v.id === keyword || v.title.includes(keyword))
        .slice(0, 12);
      return rows.map(show).join("\n\n") || "没有匹配的记录。";
    }
    if (e.actor !== owner)
      return "只有绑定者可以发起智能问答和整理。你可以在本群查询「任务」「决定」或「历史」。";
    const draft = draftRequest(text, Boolean(e.person), members);
    if (draft === "command" && !(directed && text.startsWith("整理"))) return;
    if (!directed) this.feedback?.wait(zh.typing);
    if (inputOnly(text)) return this.answer(text, []);
    if (
      /(?:私聊|私信|单聊|其他群|其它群|所有群|跨群).{0,10}(?:对话|记录|聊天|发言|历史|内容|消息)|(?:总结|分析|回顾|概括|汇总).{0,10}(?:私聊|私信|单聊|其他群|其它群|所有群|跨群)/.test(
        text,
      )
    )
      return "只能读取当前项目群的可见消息。私聊记录和其他群的内容不会被读取。";
    const participants = participantQuery(text);
    if (participants) {
      if ("hint" in participants) return participants.hint;
      if (!directed) this.feedback?.wait(zh.counting);
      const result = await this.channel.participants(
        group,
        participants.from,
        participants.to,
        e.message,
      );
      return participationText(participants.label, result, members);
    }
    if (
      /^(?:你)?(?:能不能|能否|可以|能|可不可以)(?:看到|读取|看见|查看)(?:群里的?|群聊的?)?(?:历史记录|历史消息|聊天记录)[吗么？?]*$/.test(
        text,
      )
    )
      return "我只能查看这个项目群中飞书授权可见的消息。可以问「过去3天有哪些人参与了讨论？」或「今天群里讨论了什么？」。";
    if (asksAboutDiscussion(text) || (directed && text.startsWith("整理"))) {
      if (!directed) this.feedback?.wait(zh.reading);
      const now = Date.now();
      const range = discussionWindow(text, now) ?? {
        from: now - 72 * 3600000,
        to: now,
        label: "过去3天",
      };
      if ("hint" in range) return range.hint;
      const history = await this.channel.history(range.from, range.to, group, e.message);
      const context = [!inGroup && this.scope.name, range.label].filter(Boolean).join(" · ");
      if (!history.lines.length)
        return `${context}没有找到可供分析的群聊文字，已排除机器人及向它发出的指令。${history.partial ? "部分记录未能读取。" : ""}`;
      // Keep whole, recent messages and report only the number actually sent.
      const lines = [];
      let remaining = 8000 - text.length;
      for (const line of history.lines.toReversed()) {
        if (line.length > remaining) break;
        lines.unshift(line);
        remaining -= line.length + 1;
      }
      if (!lines.length) return "请缩短问题，给历史消息留出空间。";
      const partial = history.partial || lines.length < history.lines.length;
      const source = [context, `${lines.length} 条可见群聊文字`, partial && "仅部分记录"]
        .filter(Boolean)
        .join(" · ");
      return [await this.answer(text, lines), source].join("\n\n");
    }
    if (draft || (directed && !isQuestion(text))) return;
    return this.answer(text, []);
  }
  private async message(e: Inbound, personal: boolean) {
    const { key, owner, dm } = this.scope;
    const { text, actor, chat } = e;
    if (actor !== owner || !dm) return;
    const source = `${personal ? "私聊" : "项目群"} · ${e.message}`;
    const edit = /^修改\s+(\w+)\s+(.+)$/s.exec(text);
    if (edit?.[1] && edit[2] && personal) {
      const d = this.db.preview(key, edit[1]);
      if (!d || d.author !== actor) throw new Problem("stale");
      const [title = "", second = "", due] = edit[2].split(/[|｜]/).map((x) => x.trim());
      const p = d.proposal;
      if (p.type === "task")
        return this.draft(
          {
            ...p,
            title,
            person: e.person || second || p.person,
            due: due === undefined ? p.due : due || undefined,
          },
          d.shared,
          d.source,
          d,
        );
      if (p.type === "decision")
        return this.draft({ ...p, title, why: second || p.why }, d.shared, d.source, d);
      throw new Problem("invalid");
    }
    const manage = /^(替代|失效|提醒)\s+(\w+)(?:\s+(.+))?$/s.exec(text);
    if (manage?.[2]) {
      const row = this.db.lookup(key, manage[2]);
      if (!row || (!personal && !row.shared)) throw new Problem("missing");
      if (manage[1] === "提醒" && row.type === "task" && row.delivery === "sent") {
        return this.draft(
          {
            type: "remind",
            title: row.title,
            previous: row.id,
            person: row.assignee.name,
            due: row.due,
          },
          row.shared,
          row.source,
        );
      }
      if (row.type !== "decision" || row.archived) throw new Problem("invalid");
      if (manage[1] === "失效")
        return this.draft({ type: "archive", title: row.title, previous: row.id }, row.shared, source);
      if (manage[1] === "替代" && manage[3]) {
        const [title = "", why = ""] = manage[3].split(/[|｜]/);
        return this.draft({ type: "decision", title, why, previous: row.id }, row.shared, source);
      }
      throw new Problem("invalid");
    }
    const decide = /^(?:决定|记住)\s+(.+)$/s.exec(text);
    if (decide?.[1]) {
      const [title = "", why = ""] = decide[1].split(/[|｜]/);
      return this.draft({ type: "decision", title, why }, !personal, source);
    }
    const assign = /^(?:派给|交给|请|让|派任务)\s*([^\s，,]+)[\s，,]+(.+)$/s.exec(text);
    if ((assign?.[1] && assign[2]) || e.person) {
      const title = e.person ? text.replace(/^(?:请|让|派给|交给|派任务)\s*/, "") : (assign?.[2] ?? "");
      const due = /(?:截止|于)\s*(\d{4}-\d\d-\d\d)$/.exec(title);
      return this.draft(
        {
          type: "task",
          title: due ? title.slice(0, due.index) : title,
          person: e.person ?? assign?.[1] ?? "",
          due: due?.[1],
        },
        !personal,
        source,
      );
    }
    const summary = /^整理(?:今天|最近(\d{1,2})小时)?(?:的)?(?:讨论|消息)?$/.exec(text);
    const minutes = /^https:\/\/[\w-]+\.feishu\.cn\/minutes\/([a-zA-Z0-9_-]+)(?:[?#].*)?$/.exec(text);
    this.feedback?.wait(zh.extracting);
    let lines: string[],
      origin = source;
    if (summary) {
      const now = Date.now(),
        hours = summary[1] ? z.coerce.number().int().min(1).max(24).parse(summary[1]) : undefined;
      const since = hours ? now - hours * 3600000 : Date.parse(`${day(now)}T00:00:00+08:00`);
      if (!this.scope.group) throw new Problem("pairing");
      lines = (await this.channel.history(since, now, this.scope.group, e.message)).lines;
      if (!lines.length) throw new Problem("history");
      origin = `${hours ? `最近 ${hours} 小时` : "今天"} · ${lines.length} 条可见消息 · ${e.message}`;
    } else if (minutes?.[1]) {
      if (!personal) throw new Problem("denied");
      lines = await this.channel.transcript(minutes[1]);
      origin = `妙记 · ${minutes[1]}`;
    } else {
      if (text.startsWith("整理最近")) throw new Problem("invalid");
      lines = text.match(/[\s\S]{1,500}/g) ?? [];
    }
    const result = await this.analyze(lines);
    for (const proposal of result.items) await this.draft(proposal, !personal, origin);
    if (result.pending.length || !result.items.length || !personal) {
      const feedback = [];
      if (result.pending.length) feedback.push(`待定\n${result.pending.join("\n")}`);
      if (!personal && result.items.length)
        feedback.push(`已将 ${result.items.length} 项草稿私发给发起人确认。`);
      await this.send(chat, {
        text:
          feedback.join("\n") ||
          "这次没有生成草稿。可以补充负责人和交付内容，或直接问「最近讨论了什么？」。",
      });
    }
  }
}
