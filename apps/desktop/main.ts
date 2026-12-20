import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, ipcMain, Menu, nativeImage, session } from "electron";
import { z } from "zod";

import { registerBundledLogin } from "../../packages/agent/index.ts";
import { Store } from "../../packages/core/store.ts";
import { Controller } from "./controller.ts";
import { verify } from "./smoke.ts";

registerBundledLogin();
const smoke = process.argv.includes("--smoke");
const dir = smoke
  ? mkdtempSync(join(tmpdir(), "bolter-preview-"))
  : join(app.getPath("appData"), "Bolter 2");
mkdirSync(dir, { recursive: true, mode: 0o700 });
app.setPath("userData", dir);
app.setName("Bolter");
const file = join(import.meta.dirname, "index.html");
// This marker defers the first read after a signer change. It is not a
// credential or a grant: macOS still verifies the actual running signature.
function keychainProfile() {
  if (process.platform !== "darwin") return;
  if (smoke) return "smoke";
  if (!app.isPackaged) return `dev-${process.versions.electron}`;
  const pkg = JSON.parse(readFileSync(join(app.getAppPath(), "package.json"), "utf8"));
  return z.object({ keychainProfile: z.string().min(1).max(100) }).parse(pkg).keychainProfile;
}
let win: BrowserWindow | undefined;
let controller: Controller | undefined;
if (!smoke && !app.requestSingleInstanceLock()) app.quit();
else {
  if (smoke) app.dock?.hide();
  app.on("second-instance", () => {
    win?.show();
    win?.focus();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", () => {
    controller?.close();
    ipcMain.removeHandler("bolter:run");
  });
  app
    .whenReady()
    .then(async () => {
      session.defaultSession.setPermissionRequestHandler((_web, _permission, cb) => cb(false));
      session.defaultSession.setPermissionCheckHandler(() => false);
      const mac = process.platform === "darwin";
      if (mac) {
        const tile = nativeImage.createFromPath(join(import.meta.dirname, "dock.png"));
        if (smoke && tile.getSize().width !== 1024) throw Error("Missing Dock tile");
        if (!smoke && !tile.isEmpty()) app.dock?.setIcon(tile);
      }
      Menu.setApplicationMenu(
        mac
          ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }])
          : null,
      );
      const window = new BrowserWindow({
        width: 1060,
        height: 738,
        minWidth: 780,
        minHeight: 560,
        show: false,
        title: "Bolter",
        ...(mac
          ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 18, y: 18 } }
          : {}),
        webPreferences: {
          preload: join(import.meta.dirname, "preload.cjs"),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webSecurity: true,
          devTools: false,
          backgroundThrottling: !smoke,
        },
      });
      win = window;
      if (mac && !smoke) {
        let quitting = false;
        app.on("before-quit", () => {
          quitting = true;
        });
        app.on("activate", () => {
          window.show();
          window.focus();
        });
        window.on("close", (event) => {
          if (!quitting) {
            event.preventDefault();
            window.hide();
          }
        });
      }
      const web = window.webContents;
      web.setWindowOpenHandler(() => ({ action: "deny" }));
      web.on("will-navigate", (event) => event.preventDefault());
      if (smoke)
        web.on("console-message", (details) => {
          if (details.level === "error")
            console.error("renderer error", details.lineNumber, details.message.slice(0, 160));
        });
      const language = smoke
        ? process.argv.includes("--english")
          ? "en"
          : "zh"
        : app.getLocale().startsWith("zh")
          ? "zh"
          : "en";
      const main = new Controller(
        new Store(join(dir, "bolter.sqlite")),
        language,
        `v${app.getVersion()}`,
        () => {
          if (!web.isDestroyed()) web.send("bolter:changed");
        },
        keychainProfile(),
        dir,
      );
      controller = main;
      ipcMain.handle("bolter:run", (event, input: unknown) => {
        if (
          event.sender !== web ||
          event.senderFrame !== web.mainFrame ||
          event.senderFrame.url !== pathToFileURL(file).href
        )
          return { ok: false, code: "denied" };
        return main.run(input);
      });
      if (smoke) {
        session.defaultSession.webRequest.onBeforeRequest(
          { urls: ["https://*/*", "http://*/*", "wss://*/*", "ws://*/*"] },
          (_req, cb) => cb({ cancel: true }),
        );
      }
      main.start();
      await window.loadFile(file);
      if (smoke) {
        await verify(window, app.isPackaged ? dir : join(app.getAppPath(), ".cache"));
        app.quit();
      } else window.show();
    })
    .catch((error) => {
      if (smoke) console.error("Smoke failure", error);
      else console.error(JSON.stringify({ module: "desktop", code: "startup" }));
      app.exit(1);
    });
  if (smoke) app.on("quit", () => rmSync(dir, { recursive: true, force: true }));
}
