import { channelsEn, channelsZh } from "@pibot/channels-contract/i18n";
import { expect, it } from "vitest";
import { type Directory, prepareMessage } from "../src/brain/router.ts";
import { menuCommands } from "../src/brain/switch-card.ts";

const directory: Directory = {
  pi: { name: "Botler", target: { kind: "bot", botId: "main" }, keys: ["botler"] },
  entries: [],
};

it("distinguishes one-hour codes from lasting account bindings", () => {
  for (const key of ["channels.im.pairingOwner", "channels.im.pairing"] as const) {
    expect(channelsZh[key]).toMatch(/配对码.*1 小时内有效.*无需每小时重新配对/);
    expect(channelsEn[key]).toMatch(
      /code expires in 1 hour.*stays linked|code \{code\} expires in 1 hour.*stays linked/,
    );
    for (const text of [channelsZh[key], channelsEn[key]]) {
      expect(text.match(/\{code\}/g)).toHaveLength(1);
    }
  }
});
it("advertises Botler and accepts both current and legacy channel commands", () => {
  for (const text of ["回到 Botler", "back to Botler", "/botler", "/pi", "回到 Pi"]) {
    expect(prepareMessage({ text }, directory).command).toEqual({ name: "pi", args: "" });
  }
  expect(
    prepareMessage({ text: "", command: { name: "botler", args: "hello" } }, directory),
  ).toEqual({ text: "hello", command: undefined });
  for (const language of ["zh", "en"] as const) {
    expect(menuCommands([], language).map((c) => c.name)).toEqual(["switch", "botler", "help"]);
  }
});
