import { readFileSync } from "node:fs";
import { FeishuMethods, FeishuScopes, feishuReadTools, PlanMethods } from "@pibot/botler-contract";
import { FeishuMcp } from "@pibot/feishu-mcp";
import { expect, it, vi } from "vitest";
import { z } from "zod";

const read = (file: string) =>
  readFileSync(new URL(`../../../docs/guide/zh/${file}`, import.meta.url), "utf8");
const scopes = z.array(z.string().regex(/^[a-z][a-z0-9_.]*:[a-z0-9_.:]+$/)).min(1);
const groups = z.record(z.string(), scopes);
const identities = ["tenant", "user"] as const;
const snapshot = z
  .strictObject({
    scopes: z.strictObject({ tenant: scopes, user: scopes }),
  })
  .parse(JSON.parse(read("Botler-feishu/scopes.json"))).scopes;
const manifest = z
  .strictObject({
    schemaVersion: z.literal(1),
    status: z.literal("embedded"),
    consoleCheckedOn: z.iso.date(),
    grants: z.strictObject({ tenant: groups, user: groups }),
    tools: z.record(
      z.string().regex(/^feishu_[a-z_]+$/),
      z.strictObject({
        identity: z.enum(identities),
        requires: z.array(z.string()).min(1),
        operation: z.enum(["read", "confirm_read", "confirm_write"]),
        binding: z.string().min(1),
      }),
    ),
  })
  .parse(JSON.parse(read("Botler-feishu/mcp-permissions.json")));

it("keeps every user grant in sync with the desktop OAuth request and access protocol", () => {
  const permissions = PlanMethods["botler.work.access"].params.shape.permission.options;
  expect(Object.keys(manifest.grants.user).sort()).toEqual([...permissions].sort());
  for (const permission of permissions) {
    expect(manifest.grants.user[permission]).toEqual(FeishuScopes[permission].split(" "));
  }
});

it("matches the checklist per identity and exports only enabled scopes", () => {
  const checklist = read("Botler-飞书权限清单.md");
  expect(checklist).toContain(manifest.consoleCheckedOn);
  const sections = checklist.split(/^## \d+\. /m);
  for (const [index, identity] of identities.entries()) {
    const rows = (sections[index + 1] ?? "")
      .split("\n")
      .filter((line) => line.startsWith("| ") && line.includes(" | `"))
      .map((line) => line.split("|").map((cell) => cell.trim().replaceAll("`", "")));
    const all = Object.entries(manifest.grants[identity]).flatMap(([group, values]) =>
      values.map((scope) => [group, scope]),
    );
    expect(rows.map((row) => row.slice(1, 3)).sort()).toEqual(all.sort());
    expect(new Set(all.map(([, scope]) => scope)).size).toBe(all.length);
    const enabled = rows.filter((row) => row[3] === "已开通").map((row) => row[2]);
    expect([...snapshot[identity]].sort()).toEqual(enabled.sort());
    for (const row of rows) expect(["已开通", "未开通"]).toContain(row[3]);
  }
  for (const name of Object.keys(manifest.tools)) expect(checklist).toContain(name);
});

it("separates the two history identities and requires confirmation for every write", () => {
  const { tools, grants } = manifest;
  for (const [identity, extra] of [
    ["tenant", "im:message.group_msg"],
    ["user", "im:message.group_msg:get_as_user"],
  ] as const) {
    const tool =
      tools[identity === "tenant" ? "feishu_bot_group_history" : "feishu_user_group_history"];
    expect(tool).toMatchObject({ identity, requires: ["history"], operation: "read" });
    expect(grants[identity].history).toEqual(["im:message:readonly", extra]);
    expect(snapshot[identity]).toEqual(expect.arrayContaining(["im:message:readonly", extra]));
  }
  for (const { identity, requires } of Object.values(tools)) {
    for (const grant of requires) expect(Object.hasOwn(grants[identity], grant)).toBe(true);
  }
  const userTools = Object.values(tools).filter((tool) => tool.identity === "user");
  const queries = FeishuMethods["botler.work.feishuRead"].params.shape.query.options;
  const drafts = FeishuMethods["botler.work.feishuReview"].params.shape.draft.options;
  expect(userTools).toHaveLength(queries.length + drafts.length + 1);
  for (const query of queries) {
    const binding = query.shape.kind.value;
    const grant = binding === "members" ? "groups" : binding === "agenda" ? "calendar" : binding;
    expect(userTools).toContainEqual({
      identity: "user",
      binding,
      operation: "read",
      requires: [grant],
    });
  }
  for (const draft of drafts) {
    const binding = draft.shape.kind.value;
    const requires =
      binding === "send" ? ["send"] : binding === "cancel" ? ["calendar", "cancel"] : ["calendar"];
    expect(userTools).toContainEqual({
      identity: "user",
      binding,
      operation: "confirm_write",
      requires,
    });
  }
  expect(tools.feishu_minutes_transcript).toMatchObject({
    identity: "user",
    binding: "transcript",
    operation: "confirm_read",
    requires: ["minutes"],
  });
});

it("publishes exactly the declared personal operations and only offers approved reads to Codex", () => {
  const service = new FeishuMcp({}, vi.fn(), undefined, vi.fn(), vi.fn());
  const tools = service.userModule("fixture").tools;
  const entries = Object.entries(manifest.tools).filter(([, spec]) => spec.identity === "user");
  expect(tools.map((t) => t.name).sort()).toEqual(entries.map(([name]) => name).sort());
  for (const [name, spec] of entries) {
    const tool = tools.find((t) => t.name === name);
    expect(tool?.operation).toBe(spec.operation);
    expect(Object.hasOwn(feishuReadTools, name)).toBe(spec.operation !== "confirm_write");
    if (spec.operation !== "confirm_write")
      expect(feishuReadTools[name as keyof typeof feishuReadTools]).toMatchObject({
        binding: spec.binding,
        permission: spec.requires[0],
        mainBotOnly: true,
        policy: { category: "connector", confirmationMode: "always_ask" },
      });
  }
  service.stop();
});
