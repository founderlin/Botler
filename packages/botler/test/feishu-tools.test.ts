import type { CapabilityContext } from "@pibot/brain/kit";
import type { FeishuMcp } from "@pibot/feishu-mcp";
import { expect, it, vi } from "vitest";
import { registerFeishuReads } from "../src/feishu-tools.ts";

vi.mock("@pibot/brain/kit", () => ({
  mainDesktopRun: (_local: unknown, ctx: { desktop: boolean }) => ctx.desktop,
}));

function fixture() {
  const release = vi.fn();
  const policy = vi.fn(() => release);
  const executor = vi.fn(() => release);
  const card = vi.fn(() => release);
  const grant = vi.fn(() => ({ account: "owner", id: "grant-1" }));
  const invoke = vi.fn(async () => ({ status: "ok", rows: [] }));
  const dispose = registerFeishuReads(
    {
      local: { provideToolPolicyFor: policy },
      tools: { executor, card },
    } as unknown as CapabilityContext,
    { grant, invoke } as unknown as FeishuMcp,
  );
  function lookup(entries: unknown[][]) {
    const found = entries.find(([name]) => name === "feishu_agenda")?.[1];
    if (typeof found !== "function") throw Error("missing agenda registration");
    return found;
  }
  const ctx = { desktop: true, toolInputSession: { model: { provider: "openai-chatgpt" } } };
  const authorization = { data: "grant-1", confirmedNow: true, assertCurrent: vi.fn() };
  const run = (auth = authorization) =>
    lookup(executor.mock.calls)(
      ctx,
      { input: { day: "2026-12-19" } },
      AbortSignal.timeout(2000),
      auth,
    );
  return {
    prepare: lookup(policy.mock.calls),
    run,
    grant,
    invoke,
    ctx,
    authorization,
    dispose,
    release,
  };
}
it("binds Codex reads to a single current desktop approval and one live grant", async () => {
  const { prepare, run, ctx, grant, invoke, authorization, dispose, release } = fixture();
  expect(prepare(ctx)).toMatchObject({
    primary: true,
    prepared: "grant-1",
    requests: [{ confirmationMode: "always_ask", readOnly: true, connectorId: "grant-1" }],
  });
  for (const invalid of [
    { ...ctx, desktop: false },
    { ...ctx, executionDevice: { target: "runner:1" } },
    { ...ctx, toolInputSession: { model: { provider: "other" } } },
  ]) {
    expect(prepare(invalid)).toMatchObject({ refusal: "connector_unavailable", requests: [] });
  }
  expect(await run({ ...authorization, confirmedNow: false })).toMatchObject({ isError: true });
  grant.mockReturnValueOnce({ account: "owner", id: "replacement" });
  expect(await run()).toMatchObject({ isError: true });
  expect(invoke).not.toHaveBeenCalled();
  expect(await run()).toMatchObject({ untrustedContent: true });
  expect(authorization.assertCurrent).toHaveBeenCalledOnce();
  expect(invoke).toHaveBeenCalledWith(
    "owner",
    "feishu_agenda",
    { day: "2026-12-19" },
    expect.any(AbortSignal),
    undefined,
  );
  dispose();
  expect(release).toHaveBeenCalledTimes(8 * 3);
});
it("discards a response when the owner re-pairs during the read", async () => {
  const { run, grant, invoke } = fixture();
  invoke.mockImplementationOnce(async () => {
    grant.mockReturnValue({ account: "replacement", id: "grant-2" });
    return { status: "ok", rows: [] };
  });
  expect(await run()).toEqual({ isError: true, text: "feishu_grant_expired" });
});
