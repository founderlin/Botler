import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Only the browser app and its shared, platform-neutral dependencies are site source.
// The actual Site id lives in an isolated checkout prepared with the Sites helper.
const root = ".cache/site";
const include = [
  "apps/desktop/renderer.tsx",
  "apps/desktop/site.ts",
  "apps/desktop/style.css",
  "apps/desktop/components.tsx",
  "packages/core/project.ts",
  "packages/protocol/index.ts",
  "packages/i18n/index.ts",
  "packages/ui/theme.css",
];
await mkdir(join(root, "dist"), { recursive: true });
for (const path of include) await cp(path, join(root, path));
const html = (await readFile("apps/desktop/index.html", "utf8")).replace(
  "connect-src 'none'",
  "connect-src http://127.0.0.1:43827",
);
await writeFile(join(root, "index.html"), html);
await writeFile(join(root, ".gitignore"), "dist/\nnode_modules/\n");
const { dependencies, devDependencies, version } = JSON.parse(await readFile("package.json", "utf8"));
const deps = Object.fromEntries(
  ["react", "react-dom", "zod", "lucide-react"].map((k) => [k, dependencies[k]]),
);
await writeFile(
  join(root, "package.json"),
  `${JSON.stringify(
    {
      name: "bolter-site",
      version,
      private: true,
      type: "module",
      scripts: { build: "node build.mjs" },
      dependencies: deps,
      devDependencies: { esbuild: devDependencies.esbuild },
    },
    null,
    2,
  )}\n`,
);
await cp("scripts/site-build.mjs", join(root, "build.mjs"));
