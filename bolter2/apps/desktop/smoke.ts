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
  if (!(await js('document.querySelector(".logo img")?.naturalWidth===1024')))
    throw Error("Historic avatar missing");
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
