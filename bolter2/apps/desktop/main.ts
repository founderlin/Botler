import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, Menu, session } from "electron";
import { localServer } from "../../packages/core/loopback.ts";
import { Store } from "../../packages/core/store.ts";
import { Controller } from "./controller.ts";
import { verify, verifySite } from "./smoke.ts";

const smoke = process.argv.includes("--smoke");
const dir = smoke
  ? mkdtempSync(join(tmpdir(), "bolter-preview-"))
  : join(app.getPath("appData"), "Bolter 2");
mkdirSync(dir, { recursive: true, mode: 0o700 });
app.setPath("userData", dir);
app.setName("Bolter");
const file = join(import.meta.dirname, "index.html");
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
      if (!smoke) {
        const origin = "https://bolter-team.sproutinglyric2048.chatgpt.site";
        const confirm = async (message: string, detail: string) => {
          window.show();
          window.focus();
          const choice = await dialog.showMessageBox(window, {
            type: "question",
            title: "Bolter",
            message,
            detail,
            buttons: language === "zh" ? ["取消", "允许"] : ["Cancel", "Allow"],
            defaultId: 0,
            cancelId: 0,
          });
          return choice.response === 1;
        };
        const local = localServer(
          origin,
          async (req) => {
            if (
              req.op === "connect" &&
              !(await confirm(
                language === "zh" ? "连接飞书应用？" : "Connect Feishu?",
                req.appId +
                  (language === "zh"
                    ? " · 只在本机从剪贴板读取 App Secret"
                    : " · Read the App Secret from the local clipboard only."),
              ))
            )
              return { ok: false, code: "denied" };
            const result = await main.run(req, true);
            if (req.op !== "read" && !web.isDestroyed()) web.send("bolter:changed");
            return result;
          },
          () =>
            confirm(
              language === "zh" ? "允许 Bolter 站点连接这台电脑？" : "Connect this Site to Bolter?",
              origin +
                "\n" +
                (language === "zh"
                  ? "允许此标签页在 12 小时内查看和管理本机任务、使用飞书和个人订阅。退出本机应用后失效。"
                  : "Allow this tab to manage local records, Feishu and ChatGPT for 12 hours or until the app exits."),
            ),
        );
        local.on("error", () => {
          void dialog.showMessageBox(window, {
            message: language === "zh" ? "本机连接端口不可用。" : "Local connection port unavailable.",
          });
        });
        local.listen(43827, "127.0.0.1");
        app.on("before-quit", () => {
          local.close();
          local.closeAllConnections();
        });
      }
      if (!smoke && process.argv.includes("--use-local-login")) {
        const result = await main.run({ op: "localLogin" });
        if (!result.ok) console.warn(JSON.stringify({ module: "subscription", code: result.code }));
      }
      main.start();
      await window.loadFile(file);
      if (smoke) {
        await verify(window, join(app.getAppPath(), ".cache"));
        await verifySite(main, join(app.getAppPath(), ".cache"));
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
