import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { BrowserWindow } from "electron";

export async function verify(window: BrowserWindow, dir: string) {
  const web = window.webContents;
  await mkdir(dir, { recursive: true });
  const js = (code: string) => web.executeJavaScript(code, true);
  const wait = async (selector: string) => {
    for (let i = 0; i < 60; i++) {
      if (await js(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) return;
      await delay(80);
    }
    throw Error(`Missing ${selector} ${await js("document.body.innerText.slice(0,180)")}`);
  };
  const click = async (selector: string) => {
    await wait(selector);
    await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await delay(120);
  };
  const capture = async (filename: string) => {
    await delay(300);
    await writeFile(join(dir, `${filename}.png`), (await web.capturePage()).toPNG());
  };
  await wait("[data-id=composer]");
  await capture("preview");
  await js(
    'const area=document.querySelector("[data-id=composer]");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(area,"检查样机外包装");area.dispatchEvent(new Event("input",{bubbles:true}));const assignee=document.querySelector(".composer select");assignee.value="m1";assignee.dispatchEvent(new Event("change",{bubbles:true}));',
  );
  await click("[data-id=preview]:enabled");
  await capture("review");
  await click("[data-id=notify]:enabled");
  await click("[data-kind=task]");
  await click("[data-action=claim]");
  await click("[data-action=start]");
  await click("[data-action=submit]");
  await click("[data-action=accept]");
  if (await js('document.body.innerText.includes("检查样机外包装")'))
    throw Error("Completed task should leave the open list");
  await click("[data-id=decisions]");
  await wait("[data-kind=decision]");
  await click("[data-id=settings]");
  await capture("settings");
  if (await js("document.documentElement.scrollWidth > window.innerWidth")) throw Error("Overflow");
  console.log("Bolter smoke passed");
}

import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { BrowserWindow as SiteWindow } from "electron";
import { localServer } from "../../packages/core/loopback.ts";
import type { Controller } from "./controller.ts";

async function start(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("Test HTTP server did not start");
  return `http://127.0.0.1:${addr.port}`;
}
export async function verifySite(main: Controller, dir: string) {
  let endpoint = "";
  const assets = createServer(async (req, res) => {
    const path = req.url === "/" ? "/index.html" : req.url;
    if (!path || !["/index.html", "/view.css", "/view.js"].includes(path)) {
      res.writeHead(404).end();
      return;
    }
    const bytes = await readFile(join(dir, "site/dist", path), "utf8");
    res.writeHead(200, {
      "content-type": path.endsWith("css")
        ? "text/css"
        : path.endsWith(".js")
          ? "application/javascript"
          : "text/html; charset=utf-8",
    });
    res.end(bytes.replaceAll("http://127.0.0.1:43827", endpoint));
  });
  const origin = await start(assets);
  const server = localServer(
    origin,
    (input) => main.run(input, true),
    async () => true,
  );
  endpoint = await start(server);
  const remote = new SiteWindow({
    show: false,
    width: 1100,
    height: 760,
    webPreferences: {
      partition: "site-smoke",
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  const web = remote.webContents;
  web.session.webRequest.onBeforeRequest((details, cb) =>
    cb({ cancel: ![origin, endpoint].includes(new URL(details.url).origin) }),
  );
  try {
    await remote.loadURL(origin);
    await verify(remote, `${dir}/site-check`);
    await web.executeJavaScript('document.querySelector("dialog .icon").click()');
    await delay(150);
    remote.setContentSize(390, 800);
    await delay(240);
    await writeFile(join(dir, "mobile.png"), (await web.capturePage()).toPNG());
    if (await web.executeJavaScript("document.documentElement.scrollWidth>innerWidth"))
      throw Error("Mobile overflow");
    await web.executeJavaScript('document.querySelector(".connection").click()', true);
    await delay(500);
    if (
      !(await web.executeJavaScript(
        'Boolean(document.querySelector(".settings input[placeholder*=cli_]"))',
      ))
    )
      throw Error("Site did not pair with the local SQLite service");
    const state = await main.run({ op: "read" });
    if (!state.ok || state.value.entries.length !== 6) throw Error("Demo data leaked to local storage");
    await web.executeJavaScript('document.querySelector("dialog .icon").click()');
    await delay(150);
    await web.executeJavaScript('document.querySelector("nav button").click()');
    await delay(150);
    await web.executeJavaScript(
      'const input=document.querySelector(".composer textarea");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(input,"来自 Site 的本地任务");input.dispatchEvent(new Event("input",{bubbles:true}));const picker=document.querySelector(".composer select");picker.value="m2";picker.dispatchEvent(new Event("change",{bubbles:true}));',
    );
    await delay(100);
    await web.executeJavaScript('document.querySelector("[data-id=preview]").click()');
    await delay(150);
    await web.executeJavaScript('document.querySelector("[data-id=save]").click()');
    await delay(300);
    const after = await main.run({ op: "read" });
    if (
      !after.ok ||
      after.value.entries[0]?.title !== "来自 Site 的本地任务" ||
      after.value.entries[0]?.source !== "Bolter Site"
    )
      throw Error("Site save did not reach SQLite");
    console.log("Site pairing, mobile layout and SQLite write passed");
  } finally {
    remote.destroy();
    for (const srv of [assets, server]) {
      srv.close();
      srv.closeAllConnections();
    }
  }
}
