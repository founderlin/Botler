import { discussionWindow } from "./participants.ts";
import { inputOnly } from "./questions.ts";

export type Category = "cloud" | "table" | "file" | "video" | "image" | "document" | "link" | "message";
export type FileSearch = {
  from: number;
  to: number;
  label: string;
  keyword: string;
  kind: Category;
  latest: boolean;
};
const dayMs = 86400000;
const shanghaiOffset = 8 * 3600000;
const invalidPeriod = { hint: "请指定一个已过去的日期或月份，例如「11月3日」或「上个月」。" };
// A file may predate the bot's invitation. Use the group's own visibility
// rules and pagination for unqualified searches, without expanding AI context.
function filePeriod(subject: string, now: number) {
  const local = new Date(now + shanghaiOffset);
  const relative = /上个?月|这个?月|本月/.exec(subject);
  const dated =
    /(?:(\d{4})年)?(\d{1,2})月(?:(\d{1,2})[日号]?)?/.exec(subject) ??
    /(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(subject);
  if (dated && relative) return invalidPeriod;
  if (dated || relative) {
    const explicitYear = dated?.[1];
    let year = Number(explicitYear ?? local.getUTCFullYear());
    let month = dated ? Number(dated[2]) : local.getUTCMonth() + 1;
    if (!dated && relative?.[0].startsWith("上")) {
      month--;
      if (!month) {
        year--;
        month = 12;
      }
    }
    const date = Number(dated?.[3] ?? 1);
    const start = () => Date.UTC(year, month - 1, date) - shanghaiOffset;
    if (dated && !explicitYear && start() > now) year--;
    const from = start();
    if (
      from < 0 ||
      from > now ||
      month < 1 ||
      month > 12 ||
      new Date(from + shanghaiOffset).getUTCDate() !== date
    )
      return invalidPeriod;
    const to = Math.min(now, dated?.[3] ? from + dayMs : Date.UTC(year, month, 1) - shanghaiOffset);
    return {
      from,
      to,
      label: `${year}年${month}月${dated?.[3] ? `${date}日` : ""}`,
      omit: dated?.[0] ?? relative?.[0],
    };
  }
  const window = discussionWindow(subject, now, "files");
  if (window) return window;
  return { from: 0, to: now, label: "本群可见历史" };
}

const category =
  /(?:视频|录像|录屏|短片|图片|截图|照片|图像|相片|云文档|飞书文档|文档|电子表格|表格|文件|附件|资料|链接|连接|网址|原消息|历史记录|聊天记录|消息)/;
function categoryOf(word: string): Category {
  if (/视频|录像|录屏|短片/.test(word)) return "video";
  if (/图片|截图|照片|图像|相片/.test(word)) return "image";
  if (/云文档|飞书文档/.test(word)) return "cloud";
  if (word.endsWith("表格")) return "table";
  if (word === "文档") return "document";
  if (/链接|连接|网址/.test(word)) return "link";
  if (/消息|记录/.test(word)) return "message";
  return "file";
}
// Only the owner's direct retrieval request is parsed here. Conversation and
// model results can neither request a download nor select a recipient.
export function fileRequest(text: string, now = Date.now()): FileSearch | { hint: string } | undefined {
  const q = text.trim().replace(/[吗呢吧。？?！!]+$/, "");
  if (
    inputOnly(q) ||
    /[\r\n]|^(?:派给|交给|决定|记住|修改|提醒|失效|替代|派任务|总结|分析|整理)|(?:不要|不用|别|禁止)(?:再|帮我)?(?:找|发|转|存|给)/.test(
      q,
    )
  )
    return;
  const quoted = /[《「“]([^》」”]+)[》」”]/.exec(q)?.[1];
  const subject = quoted ? q.replace(quoted, "") : q;
  const kindWord = category.exec(
    subject.replace(/(?:聊天记录|历史记录)(?:里|中|内)(?:面)?的?/g, ""),
  )?.[0];
  const explicit = /^(?:搜索|搜消息|找消息|查消息|搜一下|查找|搜一搜)\s*/.test(q);
  if (
    !kindWord &&
    !explicit &&
    !/\.(?:mp4|mov|mkv|jpe?g|png|pdf|md|csv|html?|docx?|xlsx?|pptx?)\b/i.test(q)
  )
    return;
  if (kindWord === "连接" && /检查连接|连接飞书|飞书连接|网络连接|连接状态|连接失败/.test(q)) return;
  const asks =
    /^(?:请你|请|麻烦|能否|可以|能不能|帮我|帮忙|你能|直接|再|我想要|我想|我要|在群里)*(?:查找|找|搜|查|给我|发我|发给我|转给我|转到|转发|保存|下载|打开|定位)/.test(
      q,
    );
  if (
    !asks &&
    !/(?:发|转|保存|移|给|存)(?:送|发|给|到|至)?(?:我|本人|私聊|app|bolter)|(?:有哪些|有什么)(?:文件|附件|链接|视频|图片|文档|云文档)$|(?:链接|连接|在哪[里儿]?|在哪里能找到|有哪些|是哪[个一篇份条]|有什么|在哪能看到)$|^(?:最近|最新|最后)[一1个篇份条张的]*(?:文件|图片|视频|文档|附件|链接)$|^(?:文件|附件|文档|图片|视频|链接|原消息|历史记录链接)(?:\s|$)/i.test(
      q,
    )
  )
    return;
  const period = filePeriod(subject, now);
  if ("hint" in period) return { hint: period.hint ?? invalidPeriod.hint };
  const { from, to, label } = period;
  const phrase = "omit" in period && period.omit ? q.replace(period.omit, "") : q;
  const kind = kindWord ? categoryOf(kindWord) : explicit ? "message" : "file";
  const direct =
    /^(?:找|搜索|搜|查)(?:文件|消息|聊天记录|历史记录|链接|连接|视频|图片|云文档|文档|照片|截图|附件)\s+(.+)$/.exec(
      q,
    )?.[1];
  const keyword =
    quoted ??
    (direct && from === 0 ? direct : undefined) ??
    phrase
      .replace(
        /^(?:帮我|请你|请|你能不能|能不能|可以|麻烦|能否|你能|帮忙|直接|再|给我|把|将|我想要|我想|我要|查找|找一下|找找|找|查一下|查询|查|搜索|搜一搜|搜|查看|打开|定位|下载|保存|转发|发送|发给我|发我|转给我|一下|在|从|给|我|\s)+/,
        "",
      )
      .replace(
        /(?:今天|昨天|前天|上周|本周|这周|刚才|(?:过去|最近|近|前|这)?\s*[零一二两三四五六七八九十\d]+\s*(?:天|日|分钟|小时|周))的?/g,
        "",
      )
      .replace(/(?:本群|项目群|群聊|群里|群中|群内|聊天记录|历史记录)(?:里面|面|中|里)?的?/g, "")
      .replace(
        /(?:上次|之前|前面|所有|全部|最近|最新|最后|刚刚|刚才|发布的|发过|发了|发的|分享的|上传的|收到的|转发的|提到的|有关|关于|那个|那份|那段)的?/g,
        "",
      )
      .replace(
        /(?:上|最近|最新)?(?:一|1)(?:篇|份|条|个|张|段)的?|有哪些|是什么|在哪里能找到|在哪能看到|在哪[里儿]?|是哪[个一篇份条]|有什么/g,
        "",
      )
      .replace(new RegExp(category, "g"), "")
      .replace(
        /[，,\s]*(?:请|直接|并|帮我|也|然后|把它|的)*(?:发送|转发|转移|保存|转|存|发|给|下载)(?:给|到|至)?(?:本人|我|的|到|私聊|私信|窗口|app|bolter|里|中|一下|吧|\s)+$/i,
        "",
      )
      .replace(/^[\s的：:，,]*|[\s的：:，,]*$/g, "");
  return {
    from,
    to,
    label,
    keyword: keyword.trim(),
    kind,
    latest:
      !/(?:哪些|所有|全部|有几)/.test(q) &&
      /上(?:一|1)(?:篇|条|份|个|张|段)|(?:最近|最后|最新|刚才)(?:的)?(?:一|1|那)?(?:篇|条|份|个|张|段)|(?:上次|最近|最新|最后)(?:发|发布|分享|上传)?的/.test(
        q,
      ),
  };
}
