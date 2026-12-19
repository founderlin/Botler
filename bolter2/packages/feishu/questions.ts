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
  if (direct && (!direct[2] || direct[1] === "原因" || direct[1] === "历史"))
    return { kind: direct[1], keyword: direct[2] };
  const q = value
    .replace(/[\s,，]/g, "")
    .replace(
      /^(?:请问|请|帮我)?(?:查一下|查看|查询|看看)?(?:我们|本群|群里|项目)?(?:现在|当前|目前)?(?:都有|还有|有)?(?:哪些|什么|多少)?/,
      "",
    );
  if (/^(?:任务|任务进展|任务进度|任务列表)(?:如何|怎么样|有哪些|是什么|吗)?$/.test(q))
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
