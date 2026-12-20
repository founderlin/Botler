import type { Scope, Snapshot } from "../protocol/index.ts";

const baseScopes = [
  "im:message.p2p_msg:readonly",
  "im:message.group_at_msg:readonly",
  "im:message:send_as_bot",
  "im:message.reactions:write_only",
  "im:chat:read",
  "im:chat.members:read",
];

export function permissionJson(history: boolean) {
  const tenant = history ? [...baseScopes, "im:message:readonly", "im:message.group_msg"] : baseScopes;
  return JSON.stringify({ scopes: { tenant, user: [] } }, null, 2);
}

export function bindingCommand(pin: string) {
  return `绑定 ${pin}`;
}

export function readiness(connection: Snapshot["connection"], project: Scope) {
  if (connection !== "connected") return connection;
  if (!project.owner) return "awaitOwner";
  if (!project.group) return "awaitGroup";
  if (!project.cardVerifiedAt) return "awaitCallback";
  return "connected";
}
