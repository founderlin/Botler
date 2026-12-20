import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { dockTile } from "../scripts/dock-tile.ts";

const avatar = readFileSync(new URL("../assets/avatar.png", import.meta.url));
const icon = readFileSync(new URL("../assets/icon.icns", import.meta.url));
const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");

it("ships only the approved plush hat portrait and matching macOS tile", () => {
  // Pin the original botler-hat.png and dock-hat.png without requiring the legacy app at build time.
  expect(digest(avatar)).toBe("312c47ebb2aa5bb241d75902bc2bbe0aa747ee15bd702a96065802781120a526");
  expect(digest(dockTile(icon))).toBe(
    "4abee640b8b0c25d22a0ba659fee65575e30cb1acc8ce2d46676347c38e01792",
  );
});

it("rejects damaged ICNS entries and missing Dock artwork at build time", () => {
  const damaged = Buffer.from(icon);
  damaged.writeUInt32BE(0, 12);
  expect(() => dockTile(damaged)).toThrow("Invalid icon entry");
  expect(() => dockTile(Buffer.from("69636e7300000008", "hex"))).toThrow("Missing 1024px");
});
