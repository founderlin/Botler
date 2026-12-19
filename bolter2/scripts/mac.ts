import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

if (process.platform !== "darwin") throw Error("Packaging Bolter.app requires macOS");
const require = createRequire(import.meta.url);
const { build, Platform, Arch } = require("electron-builder") as typeof import("electron-builder");
const pkg = JSON.parse(await readFile("package.json", "utf8"));
const stage = resolve(".cache", "app");
await mkdir(stage, { recursive: true });
await cp("dist", join(stage, "dist"), { recursive: true });
const { name, productName, main, description, version, type } = pkg;
await writeFile(
  join(stage, "package.json"),
  JSON.stringify({
    name,
    productName,
    main,
    description,
    version,
    type,
    author: "Bolter",
    packageManager: pkg.packageManager,
  }),
);
await build({
  projectDir: stage,
  targets: Platform.MAC.createTarget(["dir"], process.arch === "arm64" ? Arch.arm64 : Arch.x64),
  publish: "never",
  config: {
    appId: "com.bolter.team.desktop",
    productName,
    directories: { output: resolve("release") },
    files: ["dist/**", "package.json", "!node_modules/**"],
    electronVersion: pkg.devDependencies.electron,
    electronDist: resolve("node_modules/electron/dist"),
    asar: true,
    npmRebuild: false,
    mac: {
      icon: resolve("assets", "icon.icns"),
      identity: "-",
      hardenedRuntime: false,
      category: "public.app-category.productivity",
    },
  },
});
