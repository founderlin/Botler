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
    if (process.platform === "darwin" && filename.endsWith("settings")) {
      await wait("[data-id=keychain] .hint");
      if (
        !(await js(`(() => {
          const status = document.querySelector("[data-id=keychain] .hint");
          const range = document.createRange();
          range.selectNodeContents(status);
          return range.getClientRects().length === 1 && status.scrollWidth <= status.clientWidth + 1;
        })()`))
      )
        throw Error(`Keychain status must fit one line at ${filename}`);
    }
    const overflow = await js(
      `Array.from(document.querySelectorAll(".toolbar,.row,.preferences-content,.steps,.heading,nav,.item,.grid-task,.actions,.modal,.scroll")).find(x=>x.scrollWidth>x.clientWidth+2)?.className`,
    );
    if (overflow) throw Error(`Clipped ${overflow} at ${filename}`);
    await writeFile(join(dir, `${filename}.png`), (await web.capturePage()).toPNG());
  };
  await wait("[data-id=composer]");
  await js('document.querySelector(".logo img").decode()');
  if (!(await js('document.querySelector(".logo img")?.naturalWidth===384')))
    throw Error("Blue top-hat avatar missing");
  await capture("preview");
  await click("[data-id=files]");
  await wait("dialog.files p");
  await capture("files");
  await click("dialog.files header button");
  await click("[data-id=checkMine]");
  if (await js('document.querySelectorAll("[data-kind=task]").length!==1'))
    throw Error("Review filter failed");
  await click("[data-id=tasks]");
  await click("[data-id=extract]");
  await wait(".composer.extract");
  await capture("extract");
  await click(".extract button[type=button]");
  await js(
    'const area=document.querySelector("[data-id=composer]");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(area,"检查样机外包装");area.dispatchEvent(new Event("input",{bubbles:true}));const assignee=document.querySelector(".composer select");assignee.value="m1";assignee.dispatchEvent(new Event("change",{bubbles:true}));',
  );
  await click("[data-id=preview]:enabled");
  await capture("review");
  await click("[data-id=notify]:enabled");
  await click("[data-kind=task]");
  await capture("detail");
  await js(
    'document.querySelector(".detail button").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true}))',
  );
  await delay(90);
  if (await js('document.querySelector(".detail h3")?.textContent==="检查样机外包装"'))
    throw Error("Next task failed");
  await js(
    'document.querySelector(".detail button").dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowUp",bubbles:true}))',
  );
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
  await click("[data-id=intelligence]");
  await capture("model");
  await click("[data-id=apps]");
  await capture("apps");
  await click("[data-id=feishu]");
  await capture("feishu");
  await click("[data-id=feishu-guide] summary");
  if (
    !(await js(
      '["im.message.receive_v1","card.action.trigger"].every(topic=>document.body.innerText.includes(topic))',
    ))
  )
    throw Error("Missing Feishu subscriptions");
  await capture("permissions");
  await click("[data-id=back]");
  await click("[data-id=general]");
  await click("[data-theme-option=dark]");
  window.setSize(780, 560);
  await capture("compact-settings");
  await click("[data-id=apps]");
  await click("[data-id=feishu]");
  await capture("compact-feishu");
  await click("[data-id=close-settings]");
  await click("[data-id=tasks]");
  await capture("compact");
  await js('window.dispatchEvent(new KeyboardEvent("keydown",{key:"f",metaKey:true}))');
  await wait(".find input");
  await delay(100);
  if (!(await js('document.activeElement===document.querySelector(".find input")')))
    throw Error("Search shortcut focus failed");
  await capture("compact-search");
  if (await js("document.documentElement.scrollWidth > window.innerWidth")) throw Error("Overflow");
  console.log("Bolter smoke passed");
}
