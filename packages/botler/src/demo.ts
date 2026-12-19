import type { WorkFields } from "@pibot/botler-contract";

const defaults = {
  deadline: null,
  latestAction: null,
  dependency: "",
  followUp: "",
  stopCondition: "",
  owner: "",
  recipient: "",
};

export function demoWork(language: "zh" | "en", now: Date) {
  const zh = language === "zh";
  const at = (hours: number) => new Date(now.valueOf() + hours * 3600000).toISOString();
  const bracket: WorkFields = {
    ...defaults,
    title: zh ? "A 样机支架" : "Prototype A bracket",
    project: zh ? "A 样机支架复核" : "Bracket review",
    deadline: at(2),
    dependency: zh
      ? "核对 C1 机身与安装空间是否对应同一版图纸"
      : "Confirm the C1 chassis and mounting envelope use the same drawing revision",
    followUp: zh
      ? "图纸和测量基准核对后重新评估"
      : "Review after the drawing and measurement datum are verified",
    stopCondition: zh ? "本人确认可以冻结" : "Owner confirms the freeze",
  };
  const ocr: WorkFields = {
    ...defaults,
    title: zh ? "二号线 OCR 排期" : "Line 2 OCR schedule",
    project: zh ? "二号线 OCR 验证" : "Line 2 OCR verification",
    deadline: at(30),
    latestAction: at(27),
    dependency: zh ? "等待陈宁确认停线窗口" : "Wait for Chen Ning to confirm the line stoppage",
    followUp: zh
      ? "窗口确认，或继续等待将影响交付"
      : "Window confirmed or further waiting threatens delivery",
    stopCondition: zh ? "本人确认排期已发" : "Owner confirms the schedule was sent",
    recipient: zh ? "客户" : "Client",
  };
  return [
    {
      scenario: "bracket" as const,
      fields: bracket,
      status: "decision" as const,
      draft: zh
        ? "A 样机 R2 支架暂缓冻结。请核对图纸版本及测量基准。核实前保留实拍备选安排。"
        : "Hold the Prototype A R2 bracket freeze. Check the drawing revision and measurement datum. Keep the backup shoot available.",
      evidence: [
        zh
          ? "机械评审 · C1 机身深度 86 mm，R2 支架上限 78 mm，差 8 mm。"
          : "Mechanical review · C1 chassis depth is 86 mm and mounting space is 78 mm, a gap of 8 mm.",
        zh
          ? "样机晨会 · R2 支架 11:00 前冻结，需核对测量基准。"
          : "Prototype stand-up · R2 freezes at 11:00. Verify the measurement datum.",
        zh
          ? "DEMO 实拍会 · 如果冻结延期，保留实拍备选安排。"
          : "DEMO shoot · Keep a backup slot if the freeze slips.",
      ].map((text) => ({ source: "meeting" as const, text })),
    },
    {
      scenario: "schedule" as const,
      fields: ocr,
      status: "review" as const,
      draft: zh
        ? "W17 二号线 OCR 验证排期\n第一阶段 · 先用 200 张照片完成离线验证。\n第二阶段 · 停线窗口待定，届时完成现场验证。"
        : "W17 · Line 2 OCR\nStage 1 · Offline validation using 200 photos.\nStage 2 · On-site verification. Downtime TBD.",
      evidence: [
        {
          source: "meeting" as const,
          text: zh
            ? "排期会上确认发送期限，陈宁负责确认可用的停线窗口。"
            : "The scheduling meeting confirmed the delivery deadline. Chen Ning owns the line stoppage window.",
        },
      ],
    },
    {
      scenario: "shoot" as const,
      status: "waiting" as const,
      fields: {
        ...defaults,
        project: zh ? "DEMO 实拍" : "DEMO shoot",
        title: zh ? "DEMO 实拍" : "DEMO shoot",
        dependency: zh ? "等待支架结论" : "Await bracket decision",
      },
    },
    {
      scenario: "site" as const,
      status: "waiting" as const,
      fields: {
        ...defaults,
        project: ocr.project,
        title: zh ? "二号线 OCR · 现场验证" : "Line 2 OCR · On-site validation",
        dependency: zh ? "现场采集与验收" : "On-site sample capture and acceptance",
        stopCondition: zh ? "本人确认现场验证通过" : "Owner confirms on-site validation passed",
      },
    },
  ];
}
