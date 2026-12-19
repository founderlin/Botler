import { en, zh } from "@pibot/i18n";
import { expect, it } from "vitest";
import { decodeMemories, encodeMemories } from "../workspace/memory/settings/transfer.ts";

it("keeps both UI languages free of upstream branding and download links", () => {
  for (const table of [zh, en]) {
    expect(
      Object.entries(table).filter(([, value]) => /\bpi[ -]?bot\b|pibotspace/i.test(value)),
    ).toEqual([]);
  }
});
it("exports Botler memories and accepts previous Markdown backups", () => {
  const backup = encodeMemories([]);
  expect(backup).toContain("# Botler memory export");
  expect(backup).toContain("botler-memory");
  expect(decodeMemories(backup)).toEqual([]);
  expect(
    decodeMemories(backup.replace("Botler", "Pi Bot").replace("botler-memory", "pibot-memory")),
  ).toEqual([]);
  expect(() => decodeMemories(backup.replace("botler-memory", "text"))).toThrow(
    "memory_import_format",
  );
});
