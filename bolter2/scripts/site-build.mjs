import { cp } from "node:fs/promises";
import { build } from "esbuild";

await build({
  entryPoints: ["apps/desktop/renderer.tsx"],
  bundle: true,
  platform: "browser",
  jsx: "automatic",
  minify: true,
  target: "es2022",
  outfile: "dist/view.js",
});
await cp("index.html", "dist/index.html");
