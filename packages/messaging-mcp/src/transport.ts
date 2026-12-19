import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport, Server, type Tool } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { MessagingModule, MessagingTool } from "./index.ts";

const object = z.record(z.string(), z.unknown());
export function messagingServer(module: MessagingModule) {
  const tools = new Map<string, MessagingTool>();
  const catalog: Tool[] = [];
  for (const tool of module.tools) {
    if (
      !/^[a-z][a-z0-9_]*$/.test(tool.name) ||
      !tool.name.startsWith(module.platform + "_") ||
      tools.has(tool.name)
    ) {
      throw Error("invalid_messaging_tool");
    }
    const schema = z.toJSONSchema(tool.input, { io: "input" });
    if (schema.type !== "object") throw Error("invalid_messaging_schema");
    tools.set(tool.name, tool);
    catalog.push({
      name: tool.name,
      description: tool.description,
      inputSchema: { ...object.parse(schema), type: "object" },
      annotations: { readOnlyHint: tool.operation !== "confirm_write" },
      _meta: { "botler/identity": module.identity, "botler/operation": tool.operation },
    });
  }
  const server = new Server(
    { name: "botler-" + module.platform, version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler("tools/list", async () => ({ tools: catalog }));
  server.setRequestHandler("tools/call", async ({ params }, ctx) => {
    const failure = (text: string) => ({
      isError: true,
      content: [{ type: "text" as const, text }],
    });
    const tool = tools.get(params.name);
    if (!tool) return failure("unknown_tool");
    const input = tool.input.safeParse(params.arguments ?? {});
    if (!input.success) return failure("invalid_arguments");
    try {
      const signal = AbortSignal.any([ctx.mcpReq.signal, AbortSignal.timeout(60000)]);
      signal.throwIfAborted();
      const value = await tool.execute(object.parse(input.data), signal);
      signal.throwIfAborted();
      const result = object.parse(tool.output.parse(value));
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        structuredContent: result,
      };
    } catch {
      // SDK error messages can include raw arguments or upstream responses.
      return failure("messaging_request_failed");
    }
  });
  return server;
}

/** One request per linked pair. This binds the trusted account/group and cancellation to just
 * this operation, including concurrent requests during re-pairing. No port or subprocess. */
export async function callMessagingTool(
  module: MessagingModule,
  name: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const [local, remote] = InMemoryTransport.createLinkedPair();
  const server = messagingServer(module);
  const client = new Client({ name: "botler", version: "1.0.0" });
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(60000)]);
  try {
    await server.connect(remote);
    await client.connect(local, { signal: deadline });
    deadline.throwIfAborted();
    const result = await client.callTool({ name, arguments: args }, { signal: deadline });
    deadline.throwIfAborted();
    if (result.isError || !result.structuredContent) throw Error("messaging_request_failed");
    return result.structuredContent;
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
}
