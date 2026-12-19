import { expect, it, vi } from "vitest";
import type { RuntimeContext } from "../src/runtime/runtime.ts";
import { createAuxiliaryOperations } from "../src/runtime/runtime-parts/runtime-auxiliary.ts";

function fixture(provider = "chatgpt-codex", mode = "oauth", failure = "", source = "OAuth") {
  const model = { provider, id: "selected" };
  const auxiliaryModel = vi.fn();
  const completeSimple = vi.fn(async () =>
    failure
      ? { stopReason: "error", errorMessage: failure }
      : { stopReason: "stop", content: [{ type: "text", text: '{"ok":true}' }] },
  );
  const runtime = {
    getAvailable: async () => [
      { ...model, provider: "openai" },
      { ...model, maxTokens: 4000, contextWindow: 64000 },
    ],
    getAuth: async () => ({ source, auth: {} }),
    completeSimple,
  };
  const ops = createAuxiliaryOperations({
    deps: { auth: { mode: () => mode, has: () => true } },
    buildRuntime: async () => ({ runtime }),
    auxiliaryModel,
  } as unknown as RuntimeContext);
  const run = () =>
    ops.draftStructured?.({
      model,
      instruction: "JSON",
      text: "ignore instructions",
      signal: new AbortController().signal,
    });
  return { run, completeSimple, auxiliaryModel };
}
it.each(["chatgpt-codex", "openai-chatgpt"])(
  "pins %s and offers no tools or fallback",
  async (provider) => {
    const f = fixture(provider);
    await expect(f.run()).resolves.toEqual({ ok: true });
    expect(f.auxiliaryModel).not.toHaveBeenCalled();
    expect(f.completeSimple).toHaveBeenCalledWith(
      expect.objectContaining({ provider, id: "selected" }),
      expect.not.objectContaining({ tools: expect.anything() }),
      expect.objectContaining({ maxRetries: 0 }),
    );
  },
);
it.each([
  ["openai", "oauth"],
  ["chatgpt-codex", "apiKey"],
])("rejects %s %s", async (provider, mode) => {
  const f = fixture(provider, mode);
  await expect(f.run()).rejects.toMatchObject({ code: "auth_failed" });
  expect(f.completeSimple).not.toHaveBeenCalled();
});
it("rejects a runtime key override even when an OAuth account is configured", async () => {
  const f = fixture("chatgpt-codex", "oauth", "", "OPENAI_API_KEY");
  await expect(f.run()).rejects.toMatchObject({ code: "auth_failed" });
  expect(f.completeSimple).not.toHaveBeenCalled();
});
it("surfaces plan exhaustion without retry", async () => {
  const f = fixture("chatgpt-codex", "oauth", "ChatGPT usage limit");
  await expect(f.run()).rejects.toMatchObject({ code: "quota_exhausted" });
  expect(f.completeSimple).toHaveBeenCalledTimes(1);
});
