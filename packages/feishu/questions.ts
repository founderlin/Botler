import type { Scope } from "../protocol/index.ts";

// Only a standalone instruction at the edge of a direct message can change its audience.
// This only sees the original owner's message, never history or model output.
function destination(clause: string) {
  const s = clause.trim().replace(/^(?:请|麻烦)?(?:直接)?/, "");
  if (
    /^(?:(?:在|到)?(?:当前)?(?:项目)?群(?:里|中|内)?(?:直接)?(?:回答|回复|答复)(?:一下)?|(?:把(?:答案|结果))?(?:回复|回答|发|发送)到(?:当前)?(?:项目)?群(?:里|中|内)?)$/.test(
      s,
    )
  )
    return { current: true } as const;
  const named =
    /^(?:在|到)\s*(?:「([^」]{1,120})」(?:群)?|([^，,。：:？！?!]{1,120}群))(?:里|内|中)?\s*(?:直接)?(?:回答|回复|答复)(?:一下)?$/.exec(
      s,
    );
  const name = (named?.[1] ?? named?.[2])?.trim();
  if (name) return { current: false, name, exact: Boolean(named?.[1]) } as const;
}

export function groupReply(text: string, groups: Scope[], selected?: string) {
  if (
    /[\r\n]|不要|别(?:在|发|回|去|到)|不用|无需|禁止|不必|不想|不在|不发|不允许|不该|私聊(?:里)?(?:回|答)|仅自己|只(?:告诉|回复|发给)我/.test(
      text,
    )
  )
    return;
  const prefix = /^([^，,：:]{1,150})[，,：:]+(.+)$/.exec(text) ?? /^(\S{1,150})\s+(.+)$/.exec(text);
  const suffix =
    /^(.+)([，,。？?！!；;])([^，,。？！?!；;]{1,150}?)[。！!]*$/.exec(text) ??
    /^(.+)(\s)(\S{1,150}?)[。！!]*$/.exec(text);
  const first = prefix?.[1] && destination(prefix[1]);
  const last = suffix?.[3] && destination(suffix[3]);
  const request = first || last;
  if (!request || (first && last)) return;
  let question = (first ? prefix?.[2] : suffix?.[1])?.trim();
  if (
    !question ||
    (!first &&
      /[：:]|转述|转发|原文|原话|引用|他说|她说|举例|例如|示例|假如|如果|假设|若/.test(question))
  )
    return;
  if (!first && (suffix?.[2] === "？" || suffix?.[2] === "?")) question += suffix[2];
  const matches = groups.filter((p) => {
    if (!p.group) return false;
    if (request.current) return groups.length === 1 || p.key === selected;
    return p.name === request.name || (!request.exact && `${p.name}群` === request.name);
  });
  return { question, project: matches.length === 1 ? matches[0] : undefined };
}

export function recordQuery(text: string) {
  const value = text.trim().replace(/[？?！!。]+$/, "");
  const direct = /^(任务|待接手|逾期|决定|当前决定|历史|原因)(?:\s+(.+))?$/.exec(value);
  if (direct?.[1] === "历史" && direct[2] && asksAboutDiscussion(value)) return;
  if (direct && (!direct[2] || direct[1] === "原因" || direct[1] === "历史"))
    return { kind: direct[1], keyword: direct[2] };
  const q = value
    .replace(/[\s,，]/g, "")
    .replace(
      /^(?:请问|请|帮我)?(?:查一下|查看|查询|看看)?(?:我们|本群|群里|项目)?(?:现在|当前|目前)?(?:都有|还有|有)?(?:哪些|什么|多少)?/,
      "",
    );
  if (/^(?:任务|待办|todo|任务进展|任务进度|任务列表)(?:如何|怎么样|有哪些|是什么|吗)?$/i.test(q))
    return { kind: "任务" };
  const filtered = /^(待接手|逾期)的?任务(?:有哪些|吗)?$/.exec(q);
  if (filtered) return { kind: filtered[1] };
  if (/^(?:已确认的|项目)?决定(?:有哪些|是什么|吗)?$/.test(q)) return { kind: "决定" };
}

export function isQuestion(text: string) {
  return /[？?]$|^(?:请问|请教|为什么|如何|怎么|能否|能不能|是否|可不可以|谁|哪[些个位]|什么|解释一下|帮我解释|总结一下)|(?:吗|么|呢|怎么样|为什么|多少|如何)$|(?:有哪些|是什么|了哪些|了什么)|^(?:who|what|why|when|where|how|can you|could you)\b/i.test(
    text,
  );
}

export function inputOnly(text: string) {
  return /(?:以下|下列|如下|这段|这篇|这份|下面).*[：:\n]|(?:不要|别|不用|无需|不必|禁止|不)(?:再|去)?(?:读|查|看|参考|总结|回顾|分析|使用|访问|获取|调取|调用)|(?:如何|怎么)(?:才能|可以)?(?:总结|分析|查看|读取)|只(?:用|分析|参考|看|根据)(?:我|这|下|本)/.test(
    text,
  );
}

// The local gate chooses the authorized data source, not the answer. Once the
// user refers to the conversation the model can reason about it in either word order.
export function asksAboutDiscussion(text: string) {
  const q = text.replace(/\s/g, "").replace(/[？?！!。]+$/, "");
  if (inputOnly(text)) return false;
  if (
    /群(?:聊|内|里|中|消息|记录)(?!回答|回复|答复)|本群|聊天记录|历史(?:对话|聊天|记录|消息|内容)|讨论了|聊过|聊了|聊的|聊些|说过|说了|谈了|大家.*(?:说|聊|提)|谁.*(?:提出|提到|反对|支持|建议|同意)/.test(
      q,
    )
  )
    return true;
  const chat = /聊天|对话|讨论|发言|消息|沟通|交流/.test(q);
  const recap =
    /总结|小结|摘要|概[括述]|归纳|梳理|提炼|回顾|汇总|复盘|盘点|整理|纪要|简报|日报|周报|回看|回溯|回忆|捋一?下/.test(
      q,
    );
  const period =
    /前天|昨天|今天|刚才|之前|此前|前面|上面|历史|最近|近期|这几天|过去|近\d|本周|上周|这周|[一二两三四五六七八九十\d](?:天|日|小时|周)/.test(
      q,
    );
  if (chat && (recap || period || isQuestion(text) || /重点|要点|结论|话题|内容|分析/.test(q)))
    return true;
  if (period && (recap || /聊|进展|争议|共识|达成|结论|要点|待办|todo|发生了什么|提到了什么/i.test(q)))
    return true;
  if (
    /^(?:麻烦|请|帮我|请帮我)?(?:简单|简要|大致)?(?:总结|小结|概括|回顾|复盘|梳理|汇总|捋一捋)(?:下|一下|一下吧|吧)?$/.test(
      q,
    )
  )
    return true;
  return /\b(?:chat history|our discussion|group chat|conversation|what did we discuss|what did we talk about)\b/i.test(
    text,
  );
}

// Only explicit actions bypass questions. Unrecognized requests go to the
// read-only model. Notes can propose drafts but can never send or save one.
export function draftRequest(text: string, mentioned: boolean, members: Scope["members"]) {
  if (
    /^(?:派给|交给|派任务|(?:修改|决定|记住|替代|失效|提醒)(?:\s|$)|https:\/\/[\w-]+\.feishu\.cn\/minutes\/|整理(?:今天|最近\d+小时)?(?:的)?(?:讨论|消息)?$)/.test(
      text,
    )
  )
    return "command";
  const assignee = /^(?:请|让)\s*([^\s，,]+)[\s，,]+/.exec(text)?.[1];
  if (isQuestion(text)) return;
  if (
    (mentioned && (/^(?:请|让)/.test(text) || !asksAboutDiscussion(text))) ||
    (assignee && members.some((m) => m.name === assignee))
  )
    return "command";
  if (
    /(?:派发|创建|分配|新增|指派|提取|生成|添加|安排|拆解|记录|建一?个).{0,10}(?:任务|决定|待办|草稿|todo)|(?:负责|交付|截止|跟进|待定|决定了|敲定|决议|已决定|由\S{1,12}(?:完成|确认|核对|准备|提交|处理|复核|验收))|^(?:整理|派单|会议记录|会议纪要|任务[：:]|待办[：:])/i.test(
      text,
    )
  )
    return "notes";
  if (
    members.some((m) => text.startsWith(m.name)) &&
    /周[一二三四五六日]|明天|今天|下周|完成|提交|复核|核对|验收/.test(text)
  )
    return "notes";
}
