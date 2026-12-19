import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { callMessagingTool, type MessagingModule, messagingServer } from "../src/index.ts";

function fixture() {
  const execute = vi.fn(async (input: Record<string, unknown>, _signal: AbortSignal) => ({
    value: input.query,
  }));
  const tool = {
    name: "example_lookup",
    description: "Find one item",
    operation: "read" as const,
    input: z.strictObject({ query: z.string() }),
    output: z.strictObject({ value: z.string() }),
    execute,
  };
  const module: MessagingModule = { platform: "example", identity: "user", tools: [tool] };
  return { module, tool, execute };
}
it("negotiates a real MCP session, lists schemas and rejects unbound parameters", async () => {
  const { module, execute } = fixture();
  const server = messagingServer(module);
  const client = new Client({ name: "fixture", version: "1" });
  const [local, remote] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(remote);
    await client.connect(local);
    const { tools } = await client.listTools();
    expect(tools).toMatchObject([
      {
        name: "example_lookup",
        inputSchema: { type: "object", additionalProperties: false, required: ["query"] },
        annotations: { readOnlyHint: true },
      },
    ]);
    for (const [name, args] of [
      ["example_lookup", { query: "abc", account: "other" }],
      ["example_unknown", {}],
    ] as const) {
      expect((await client.callTool({ name, arguments: args })).isError).toBe(true);
    }
    expect(execute).not.toHaveBeenCalled();
    const result = await client.callTool({ name: "example_lookup", arguments: { query: "a" } });
    expect(result.structuredContent).toEqual({ value: "a" });
    expect(execute).toHaveBeenCalledTimes(1);
    execute.mockRejectedValueOnce(Error("upstream-private"));
    const failed = await client.callTool({
      name: "example_lookup",
      arguments: { query: "private-input" },
    });
    expect(failed.isError).toBe(true);
    expect(JSON.stringify(failed)).not.toContain("private");
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
});
it("refuses duplicate and cross-platform names, cancelled calls and malformed responses", async () => {
  const { module, tool, execute } = fixture();
  expect(() => messagingServer({ ...module, tools: [tool, tool] })).toThrow();
  expect(() => messagingServer({ ...module, platform: "another" })).toThrow();
  await expect(
    callMessagingTool(module, tool.name, { query: "ok" }, AbortSignal.abort()),
  ).rejects.toThrow();
  expect(execute).not.toHaveBeenCalled();
  execute.mockResolvedValueOnce({ value: 123 });
  await expect(
    callMessagingTool(module, tool.name, { query: "ok" }, AbortSignal.timeout(5000)),
  ).rejects.toThrow("messaging_request_failed");
});
