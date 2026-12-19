import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

export async function buildBrowserExtensions(output = join(import.meta.dirname, "dist")) {
  const root = import.meta.dirname;
  const theme = await readFile(join(root, "../../packages/ui/src/theme/tokens.css"), "utf8");
  const ink = /--paper-ink: (#[a-f0-9]{6});/i.exec(theme)?.[1];
  if (!ink) throw new Error("Botler theme missing paper ink");
  for (const browser of ["chrome", "firefox"]) {
    const out = join(output, browser);
    await mkdir(out, { recursive: true });
    const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"));
    const result = await build({
      absWorkingDir: root,
      entryPoints: ["src/background.ts", "src/content.ts", "src/popup.ts"],
      bundle: true,
      format: "iife",
      outdir: out,
      platform: "browser",
      target: "es2022",
      // Stated here rather than read from the repository's tsconfig, so the source package Mozilla
      // rebuilds from (scripts-source.mjs) gives the same output without the workspace around it.
      tsconfigRaw: { compilerOptions: { alwaysStrict: true } },
      write: false,
      define: {
        __BOTLER_BADGE__: JSON.stringify(ink),
        __PIBOT_BROWSER__: JSON.stringify(browser),
        __PIBOT_VERSION__: JSON.stringify(manifest.version),
      },
    });
    for (const file of result.outputFiles)
      await writeFile(
        file.path,
        // esbuild names each bundled module's path in a comment; pnpm and npm lay node_modules
        // out differently, so the comments go and the same sources give the same bytes.
        file.text.replace(/^[ \t]*\/\/ (?:\.\.\/)*(?:node_modules|packages|src)\/[^\n]*\n/gm, ""),
      );
    if (browser === "firefox") {
      manifest.background = { scripts: ["background.js"] };
      // Firefox has no chrome.debugger: its build keeps the content-script abilities, and Botler
      // answers the debugger steps there with "use computer use".
      manifest.permissions = manifest.permissions.filter((permission) => permission !== "debugger");
      // `key` pins the Chrome extension id; Firefox identifies the add-on by its gecko id instead.
      delete manifest.key;
      // Mozilla requires new add-ons to declare data collection. Pages a Bot reads and the
      // addresses it visits go to the Botler app on this computer (and from there to the model
      // provider the user chose), so both are declared; nothing else leaves the browser.
      manifest.browser_specific_settings.gecko.data_collection_permissions = {
        required: ["websiteContent", "websiteActivity"],
      };
    } else {
      // Firefox's gecko id means nothing to Chrome or Edge, which warn about it.
      delete manifest.browser_specific_settings;
    }
    await writeFile(`${out}/manifest.json`, JSON.stringify(manifest, null, 2));
    await writeFile(`${out}/popup.html`, await readFile(join(root, "popup.html")));
    await writeFile(`${out}/popup.css`, await readFile(join(root, "popup.css")));
    // The app's theme tokens, so the popup uses the same colours, fonts and radii in both themes.
    await writeFile(`${out}/tokens.css`, theme);
    // The app's own icon (apps/desktop/build/icons), so the toolbar shows the same Botler.
    await cp(join(root, "_locales"), `${out}/_locales`, { recursive: true });
    await cp(join(root, "icons"), `${out}/icons`, { recursive: true });
  }
}
if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href)
  await buildBrowserExtensions();
