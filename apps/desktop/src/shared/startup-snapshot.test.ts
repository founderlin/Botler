import { en, zh } from "@pibot/i18n";
import { describe, expect, it } from "vitest";
import { readStartupDisplay } from "../renderer/app/startup-read.ts";
import { parseStartupLabels, pickStartupLabels } from "./startup-labels.ts";
import { StartupSnapshotSchema } from "./startup-snapshot.ts";

describe("Botler startup", () => {
  const base = { language: "zh", theme: "dark" } as const;
  it("upgrades a previous preview without forwarding chat or sidebar contents", () => {
    const result = StartupSnapshotSchema.parse({
      version: 1,
      ...base,
      entries: [{ key: "test", name: "legacy", unread: true }],
      inboxCount: 1,
      conversation: { name: "legacy", messages: [{ id: "test", role: "user", text: "private" }] },
    });
    expect(result).toEqual({ version: 2, ...base });
    expect(StartupSnapshotSchema.parse(result)).toEqual(result);
  });
  it("rejects legacy UI payloads and arbitrary image paths in new snapshots", () => {
    for (const extra of [
      { entries: [] },
      { conversation: {} },
      { botlerLogo: "../icon.png" },
      { botlerLogo: "violet" },
    ])
      expect(StartupSnapshotSchema.safeParse({ version: 2, ...base, ...extra }).success).toBe(
        false,
      );
  });
  it.each(["hat", "bull", "horse"] as const)(
    "retains the %s mark even when labels are unavailable",
    async (botlerLogo) => {
      const appearance = { version: 2, ...base, botlerLogo } as const;
      const { snapshot, labels } = await readStartupDisplay(
        {
          read: async () => StartupSnapshotSchema.parse(appearance),
          labels: async () => null,
          locale: async () => "en",
        },
        "zh",
      );
      expect(snapshot).toEqual(appearance);
      expect(labels).toBeNull();
    },
  );
  it("delivers Botler branding for both startup languages", () => {
    const tables = parseStartupLabels({ zh: pickStartupLabels(zh), en: pickStartupLabels(en) });
    for (const language of ["zh", "en"] as const) {
      expect(tables?.[language]["app.name"]).toBe("Botler");
      expect(tables?.[language]["startup.settingsFailed"]).toBeTruthy();
      expect(tables?.[language]).not.toHaveProperty("startup.cached");
    }
  });
});
