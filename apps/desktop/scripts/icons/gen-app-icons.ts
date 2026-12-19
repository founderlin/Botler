// Keep platform icon shapes separate so macOS padding never reaches mobile or Windows.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dockLogos, renderHat as render, renderAvatar } from "./logo-source.ts";
import "./gen-mobile-icons.ts";

const build = fileURLToPath(new URL("../../build/", import.meta.url));
// UI assets stay small enough for the first frame. The large export is for
// integrations that supply their own circular avatar mask.
const resources = join(build, "..", "resources", "botler");
mkdirSync(resources, { recursive: true });
for (const logo of dockLogos) {
  writeFileSync(join(resources, `botler-${logo}.png`), renderAvatar(logo, 384));
  writeFileSync(
    new URL(`../../../../assets/brand/avatar/botler-${logo}.png`, import.meta.url),
    renderAvatar(logo, 1024),
  );
}
const sizes = [1024, 512, 256, 128, 64, 32, 16];
for (const platform of ["win", "linux"]) {
  const directory = join(build, "icons", platform);
  mkdirSync(directory, { recursive: true });
  for (const size of sizes) writeFileSync(join(directory, `${size}x${size}.png`), render(size));
}
for (const size of [16, 32, 48, 128])
  writeFileSync(join(build, "../../browser-extension/icons", `icon-${size}.png`), render(size));
// ICO supports PNG payloads; no native image conversion dependency is needed.
const icoSizes = sizes.filter((size) => size <= 256);
const header = Buffer.alloc(6 + 16 * icoSizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(icoSizes.length, 4);
const payloads: Buffer[] = [];
let offset = header.length;
for (const [index, size] of icoSizes.entries()) {
  const png = readFileSync(join(build, "icons", "win", `${size}x${size}.png`));
  const entry = 6 + 16 * index;
  header[entry] = size === 256 ? 0 : size;
  header[entry + 1] = size === 256 ? 0 : size;
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(png.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  payloads.push(png);
  offset += png.length;
}
writeFileSync(join(build, "icon.ico"), Buffer.concat([header, ...payloads]));
