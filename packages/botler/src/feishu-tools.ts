import { feishuReadTools } from "@pibot/botler-contract";
import { approvalEn, approvalZh } from "@pibot/botler-contract/i18n";
import { type CapabilityContext, mainDesktopRun, type ToolRunContext } from "@pibot/brain/kit";
import type { FeishuMcp, ReadName } from "@pibot/feishu-mcp";
import { isChatGPTPlanProvider } from "@pibot/protocol-base/provider-catalog";

function approvalCopy(language: string) {
  return language === "zh" ? approvalZh : approvalEn;
}
function displayValue(key: string, value: unknown) {
  if (key === "source") return String(value).split(/[?#]/)[0] ?? "";
  if ((key === "start" || key === "end") && typeof value === "number") {
    return (
      String(Math.floor(value / 60)).padStart(2, "0") + ":" + String(value % 60).padStart(2, "0")
    );
  }
  return String(value);
}

export function registerFeishuReads(ctx: CapabilityContext, feishu: FeishuMcp) {
  const releases: (() => void)[] = [];
  const eligible = (context: ToolRunContext) =>
    isChatGPTPlanProvider(context.toolInputSession?.model?.provider ?? "") &&
    !context.executionDevice?.target.startsWith("runner:") &&
    mainDesktopRun(ctx.local, context);
  for (const name of Object.keys(feishuReadTools) as ReadName[]) {
    const spec = feishuReadTools[name];
    releases.push(
      ctx.local.provideToolPolicyFor(name, (context) => {
        const grant = eligible(context) && feishu.grant(spec.permission);
        if (!grant)
          return {
            primary: true,
            requests: [],
            refusal: "connector_unavailable",
            refusalText: approvalCopy(context.language)["botler.approval.unavailable"],
          };
        return {
          primary: true,
          binding: grant.id,
          prepared: grant.id,
          requests: [{ ...spec.policy, visible: true, connectorId: grant.id, tool: name }],
        };
      }),
      ctx.tools.card(name, (_context, input, language) => {
        const copy = approvalCopy(language);
        return {
          title: copy[`botler.approval.${name}`],
          lead: copy["botler.approval.lead"],
          facts: Object.entries(input)
            .filter(([key]) => key !== "cursor")
            .map(([key, value]) => ({
              kind: "read" as const,
              label: copy[`botler.approval.${key}` as keyof typeof copy] ?? key,
              value: displayValue(key, value),
            })),
        };
      }),
      ctx.tools.executor(name, async (context, call, signal, authorization) => {
        const grant = feishu.grant(spec.permission);
        if (
          !authorization?.confirmedNow ||
          !grant ||
          grant.id !== authorization.data ||
          !eligible(context)
        )
          return { text: "feishu_approval_expired", isError: true };
        authorization.assertCurrent();
        const args = spec.schema.parse(call.input);
        const source =
          "source" in args && typeof args.source === "string" ? args.source : undefined;
        const result = await feishu.invoke(grant.account, name, args, signal, source);
        if (feishu.grant(spec.permission)?.id !== grant.id)
          return { text: "feishu_grant_expired", isError: true };
        // Chat context is bounded even for long transcripts. Keep full results in the desktop viewer.
        const text = JSON.stringify(result);
        return {
          text:
            text.length > 32000
              ? JSON.stringify({ truncated: true, excerpt: text.slice(0, 31000) })
              : text,
          untrustedContent: true,
        };
      }),
    );
  }
  return () => {
    for (const release of releases) release();
  };
}
