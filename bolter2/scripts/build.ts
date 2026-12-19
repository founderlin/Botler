import { cp, mkdir } from "node:fs/promises";
import { build } from "esbuild";

await mkdir("dist", { recursive: true });
const desktop = "apps/desktop/";
await Promise.all([
  build({
    entryPoints: [`${desktop}main.ts`],
    bundle: true,
    platform: "node",
    target: "node24",
    packages: "external",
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
  cp(`${desktop}index.html`, "dist/index.html"),
  cp("packages/agent/prompts", "dist/prompts", { recursive: true }),
]);
