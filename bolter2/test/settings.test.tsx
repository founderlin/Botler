import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Settings, type SettingsPage } from "../apps/desktop/settings.tsx";
import { type Scope, snapshot } from "../packages/protocol/index.ts";

function render(
  project: Scope,
  initial: SettingsPage = "feishu",
  connection = "connected",
  language = "zh",
  keychain?: string,
) {
  const data = snapshot.parse({
    keychain,
    project,
    connection,
    language,
    version: "v0.2.0",
    demo: false,
    appId: "cli_fixture",
    pin: "12345678",
    models: ["test"],
    model: "test",
    entries: [],
    account: "ChatGPT · …demo",
    used: 62,
    more: false,
  });
  const noop = () => {};
  return renderToStaticMarkup(
    <Settings
      data={data}
      initial={initial}
      busy={false}
      run={async () => true}
      close={noop}
      notice={null}
      locale="system"
      appearance="light"
      setLocale={noop}
      setAppearance={noop}
    />,
  );
}
const bot = { id: "ou_bot", name: "交付助理" };
const project: Scope = { key: "k", bot, members: [] };

it("shows a single manual Keychain action only while permission is pending", () => {
  for (const tab of ["general", "apps", "feishu", "intelligence"] as const) {
    const page = render(project, tab, "offline", "zh", "pending");
    expect(page.match(/data-id="keychain"/g)).toHaveLength(1);
    expect(page).toContain("允许访问");
    expect(page).toContain("始终允许");
  }
  expect(render(project, "general", "connected", "en", "automatic")).toContain("Automatic");
  expect(render(project, "general", "connected", "en", "automatic")).not.toContain("Allow access");
  expect(render(project, "general")).not.toContain("钥匙串");
});

it("keeps connection details, private codes and subscription controls out of unrelated sections", () => {
  const list = render(project, "apps");
  expect(list).toContain("交付助理");
  expect(list).toContain("等待私聊绑定");
  expect(list).not.toContain("12345678");
  expect(list).not.toContain("App Secret");
  expect(render(project, "general")).not.toContain("cli_fixture");
  expect(render(project, "intelligence")).not.toContain("12345678");
  expect(render(project, "feishu", "failed")).toContain("重新连接");
  expect(render(project, "feishu", "failed")).not.toContain("12345678");
});
it("shows each Feishu onboarding step only when applicable", () => {
  const start = render(project);
  expect(start).toContain("绑定 12345678");
  expect(start).toContain("card.action.trigger");
  const paired = { ...project, owner: "ou_1", dm: "oc_1" };
  expect(render(paired)).toContain("设为项目群");
  expect(render(paired)).not.toContain("12345678");
  const group = { ...paired, group: "oc_2", name: "联调群", members: [{ id: "ou_1", name: "小林" }] };
  const waiting = render(group);
  expect(waiting).toContain("待验证卡片");
  expect(waiting).toContain("检查连接");
  const complete = render({ ...group, cardVerifiedAt: Date.now() });
  expect(complete).toContain("小林");
  expect(complete).toContain("联调群");
  expect(complete).toContain("已验证");
  expect(complete).not.toContain("待验证卡片");
  expect(complete).not.toContain("12345678");
});

it("shows a count without a cap or progress bar in both languages", () => {
  for (const lang of ["zh", "en"]) {
    const page = render(project, "intelligence", "connected", lang);
    expect(page).toContain(lang === "zh" ? "本机不限次数" : "No local cap");
    expect(page).toContain(">62<");
    expect(page).not.toMatch(/每日上限|Daily limit|<progress|type="number"/);
  }
});
