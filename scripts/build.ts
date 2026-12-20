import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { dockTile } from "./dock-tile.ts";

await mkdir("dist", { recursive: true });
const desktop = "apps/desktop/";
await Promise.all([
  build({
    entryPoints: [`${desktop}main.ts`],
    bundle: true,
    platform: "node",
    target: "node24",
    external: ["electron"],
    banner: {
      js: 'import {createRequire as makeRequire} from "node:module";const require=makeRequire(import.meta.url);const __dirname=import.meta.dirname;const __filename=import.meta.filename;',
    },
    format: "esm",
    outfile: "dist/main.mjs",
  }),
  build({
    entryPoints: [`${desktop}preload.ts`],
    bundle: true,
    platform: "node",
    target: "node24",
    external: ["electron"],
    format: "cjs",
    outfile: "dist/preload.cjs",
  }),
  build({
    entryPoints: [`${desktop}renderer.tsx`],
    bundle: true,
    platform: "browser",
    target: "chrome140",
    jsx: "automatic",
    minify: true,
    outfile: "dist/view.js",
  }),
  cp("assets/avatar.png", "dist/avatar.png"),
  writeFile("dist/dock.png", dockTile(await readFile("assets/icon.icns"))),
  cp(`${desktop}index.html`, "dist/index.html"),
  cp("packages/agent/prompts", "dist/prompts", { recursive: true }),
]);
