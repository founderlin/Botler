export { teamEn, teamZh } from "./team-i18n.ts";
export const approvalZh = {
  "botler.approval.feishu_groups_list": "查看我的飞书群",
  "botler.approval.feishu_group_members": "查看飞书群成员",
  "botler.approval.feishu_user_group_history": "以本人身份读取飞书群消息",
  "botler.approval.feishu_contact_search": "搜索飞书联系人",
  "botler.approval.feishu_agenda": "读取飞书日程",
  "botler.approval.feishu_availability": "查询飞书忙闲",
  "botler.approval.feishu_rooms_search": "搜索飞书会议室",
  "botler.approval.feishu_minutes_transcript": "读取飞书妙记转写",
  "botler.approval.unavailable":
    "请在桌面端「设置 → 飞书」配对并授权，然后在本机 Codex 对话中重试。",
  "botler.approval.lead": "本次结果会进入当前对话，并发送给 OpenAI 由 Codex 处理。",
  "botler.approval.day": "日期",
  "botler.approval.group": "群 ID",
  "botler.approval.query": "关键词",
  "botler.approval.target": "人员或会议室 ID",
  "botler.approval.start": "开始时间（上海）",
  "botler.approval.end": "结束时间（上海）",
  "botler.approval.source": "妙记",
};

export const approvalEn = {
  "botler.approval.feishu_groups_list": "List my Feishu groups",
  "botler.approval.feishu_group_members": "List Feishu group members",
  "botler.approval.feishu_user_group_history": "Read Feishu group messages as me",
  "botler.approval.feishu_contact_search": "Search Feishu contacts",
  "botler.approval.feishu_agenda": "Read my Feishu calendar",
  "botler.approval.feishu_availability": "Check Feishu availability",
  "botler.approval.feishu_rooms_search": "Search Feishu rooms",
  "botler.approval.feishu_minutes_transcript": "Read a Feishu Minutes transcript",
  "botler.approval.unavailable":
    "Pair and authorize in Settings → Feishu, then retry in the desktop Codex chat.",
  "botler.approval.lead":
    "The result will be included in this chat and sent to OpenAI for Codex to process.",
  "botler.approval.day": "Date",
  "botler.approval.group": "Group ID",
  "botler.approval.query": "Search",
  "botler.approval.target": "Person or room ID",
  "botler.approval.start": "Start (Shanghai)",
  "botler.approval.end": "End (Shanghai)",
  "botler.approval.source": "Minutes",
} satisfies Record<keyof typeof approvalZh, string>;
