import type { z } from "zod";

export { callMessagingTool, messagingServer } from "./transport.ts";

export interface MessagingTool {
  name: string;
  description: string;
  operation: "read" | "confirm_read" | "confirm_write";
  input: z.ZodType;
  output: z.ZodType;
  execute(input: Record<string, unknown>, signal: AbortSignal): Promise<unknown>;
}

/** The host binds one identity to a session. No tool accepts credentials or selects an account. */
export interface MessagingModule {
  platform: string;
  identity: "tenant" | "user";
  tools: readonly MessagingTool[];
}
