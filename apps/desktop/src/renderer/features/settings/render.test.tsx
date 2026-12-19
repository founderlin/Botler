import { readFileSync } from "node:fs";
// Checks the desktop welcome and settings surfaces in both UI languages.
import { createTranslator, type Language } from "@pibot/i18n";
import { ProviderForm, type Task } from "@pibot/models/ui";
import type { ModelInfo, Provider, Settings, ThinkingLevel } from "@pibot/protocol";
import { ThemeProvider } from "@pibot/ui";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Composer, meetingFile } from "../botler/Composer.tsx";
import { asksForBotGroups } from "../botler/Workbench.tsx";
import { WelcomeFlow } from "../welcome/index.tsx";
import { ModelFields } from "../workspace/profile/ModelFields.tsx";
import { AppearanceControls } from "./appearance.tsx";
import { codexAccount, codexModels } from "./CodexSettings.tsx";
import { SettingsScreen } from "./index.tsx";
import { FeishuPermissions, feishuManifest, standardPermissions } from "./Plugins.tsx";

// Vitest's default CSS stub is empty, including raw CSS imports. Use the actual
// UI palette here so the preview scoping is checked against the shared source.
vi.mock("@pibot/ui/tokens.css?raw", async () => {
  const { readFileSync } = await import("node:fs");
  return {
    default: readFileSync(
      new URL("../../../../../../packages/ui/src/theme/tokens.css", import.meta.url),
      "utf8",
    ),
  };
});

const context = vi.hoisted(() => ({
  language: "zh" as Language,
  update: vi.fn(),
  navigate: vi.fn(),
}));
const settings: Settings = {
  language: "system",
  theme: "system",
  onboardingCompleted: false,
  openAtLogin: true,
  showTrayIcon: true,
  closeToTrayHintShown: false,
};
// The shell hooks live in the renderer kit. Mock its context modules rather than the
// index, so kit-internal imports (widgets) see the same fakes.
vi.mock(
  "../../../../../../packages/renderer-kit/src/settings/context.ts",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useSettings: () => ({
      settings,
      update: context.update,
      language: context.language,
      t: createTranslator(context.language),
    }),
    useT: () => createTranslator(context.language),
  }),
);
vi.mock("../../../../../../packages/renderer-kit/src/rpc/context.ts", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useRpc: () => ({ peer: null, state: "ready" }),
  useRpcEvent: () => {},
}));
vi.mock(
  "../../../../../../packages/renderer-kit/src/navigation/context.ts",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useNavigation: () => ({ openSettings: context.navigate }),
  }),
);
const provider: Provider = {
  id: "openai",
  name: "OpenAI",
  group: "common",
  auth: "apiKey",
  modelCount: 10,
  configured: true,
  keyHint: "1234",
  envDetected: true,
  envVarName: "OPENAI_API_KEY",
  available: true,
};
const task: Task = {
  busy: false,
  isBusy: () => false,
  blocked: false,
  error: undefined,
  errorKey: undefined,
  success: undefined,
  setSuccess: vi.fn(),
  run: vi.fn(),
};
const render = (element: React.ReactNode) =>
  renderToStaticMarkup(<ThemeProvider theme="dark">{element}</ThemeProvider>);
beforeEach(() => {
  context.language = "zh";
});

describe("welcome and settings static rendering", () => {
  it.each(["zh", "en"] as const)(
    "renders welcome values, switches and five progress steps in %s",
    (language) => {
      context.language = language;
      const t = createTranslator(language);
      const html = render(<WelcomeFlow onDone={() => {}} />);
      expect(html).toContain(t("welcome.title"));
      for (const value of ["team", "local", "approval"] as const)
        expect(html).toContain(t(`welcome.value.${value}.title`));
      expect(html).toContain(t("welcome.progress", { step: 1, total: 5 }));
      expect(html.match(/<li(?:\s|>)/g)).toHaveLength(5);
      expect(html).toContain(t("botler.offlineWelcome"));
      expect(html).toContain('value="system"');
      expect(html).not.toContain("WelcomeFlow (");
    },
  );
  it.each(["zh", "en"] as const)(
    "renders the settings destinations and a close action in %s",
    (language) => {
      context.language = language;
      const t = createTranslator(language);
      const html = render(<SettingsScreen section="general" onClose={() => {}} />);
      const nav = html.match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? "";
      expect(nav.match(/<button/g)).toHaveLength(3);
      expect(html).toContain("Botler");
      expect(html).not.toMatch(/pi[ -]?bot/i);
      for (const logo of ["hat", "bull", "horse"] as const) {
        expect(html.split(`title="${t(`botler.${logo}`)}"`)).toHaveLength(2);
      }
      expect(nav).toContain(t("botler.plugins"));
      for (const removed of [
        "browser",
        "permissions",
        "computer",
        "routines",
        "remote",
        "models",
      ] as const) {
        expect(nav).not.toContain(t(`settings.${removed}`).replaceAll("&", "&amp;"));
      }
      expect(nav).toContain(t("settings.general"));
      expect(nav).toContain("Codex");
      expect(html).toContain(t("setup.close"));
      // Only the tray switch remains.
      expect(html.match(/role="switch"/g)).toHaveLength(1);
      const legacy = render(<SettingsScreen section="permissions" onClose={() => {}} />);
      expect(legacy).toMatch(/data-section="general"[^>]*aria-current="page"/);
      const plugins = render(<SettingsScreen section="remote" onClose={() => {}} />);
      expect(plugins).toContain(t("botler.plugins.connectors"));
      expect(plugins).toContain(t("botler.feishu"));
      const feishu = render(
        <SettingsScreen section="remote" target="messaging" onClose={() => {}} />,
      );
      expect(feishu).toContain(t("channels.feishu.intro"));
      const permissions = render(<FeishuPermissions paired={false} />);
      expect(permissions).toContain(t("botler.plugins.authorize", { count: 7 }));
      expect(permissions).toContain(t("botler.plugins.copy"));
      expect(permissions).toContain(t("botler.pilot.members"));
      expect(permissions.match(/type="checkbox"/g)).toHaveLength(12);
      expect(feishu).not.toMatch(/Telegram|Slack|WeCom|钉钉|企业微信|Discord/);
    },
  );
  it.each(["zh", "en"] as const)(
    "keeps the composer focused on attachments and planning in %s",
    (language) => {
      context.language = language;
      const t = createTranslator(language);
      const props = {
        input: { current: null },
        text: "",
        setText: vi.fn(),
        placeholder: "",
        busy: false,
        send: vi.fn(),
        demo: false,
        planning: false,
        setMode: vi.fn(),
        meetings: [],
      };
      const html = render(<Composer {...props} />);
      expect(html).toContain('aria-haspopup="menu"');
      expect(html).toContain('type="file"');
      expect(html).toContain(t("botler.onlyPlan"));
      expect(html).not.toMatch(/Codex|MCP|gpt-/);
      const plan = render(<Composer {...props} planning />);
      expect(plan).not.toContain('type="file"');
      expect(plan).toContain('aria-pressed="true"');
      expect(plan).toContain(t("botler.planHint"));
    },
  );
  it("attaches just the requested meeting as a portable text file", async () => {
    const file = meetingFile({
      id: "meeting",
      kind: "meeting",
      title: "Review/1:2",
      body: "Notes",
      createdAt: "2026-12-19T00:00:00Z",
    });
    expect(file.name).toBe("Review_1_2.txt");
    expect(await file.text()).toBe("Notes");
  });
  it("keeps an existing ChatGPT Codex session without offering unrelated providers", () => {
    const plan = {
      ...provider,
      id: "openai-chatgpt",
      chatgpt: { state: "connected", available: true },
    } as Provider;
    const codex = { ...plan, id: "chatgpt-codex" };
    expect(codexAccount([provider, plan])).toBe(plan);
    expect(codexAccount([plan, codex], "chatgpt-codex")).toBe(codex);
    expect(codexAccount([provider])).toBeUndefined();
  });
  it("keeps only Codex text models, even with older providers saved", () => {
    const model: ModelInfo = {
      provider: "chatgpt-codex",
      id: "same",
      name: "test",
      input: ["text"],
      reasoning: false,
      contextWindow: 1024,
      cost: { input: null, output: null, cacheRead: null, cacheWrite: null },
    };
    expect(
      codexModels([
        model,
        { ...model, provider: "openai" },
        { ...model, provider: "chatgpt" },
        { ...model, input: ["image"] },
      ]),
    ).toEqual([model]);
  });
  it.each(["zh", "en"] as const)("renders long thinking lists as a picker in %s", (language) => {
    context.language = language;
    const renderLevels = (thinkingLevels: ThinkingLevel[], thinking: ThinkingLevel) => {
      const model: ModelInfo = {
        provider: provider.id,
        id: "test",
        name: "Test",
        reasoning: true,
        thinkingLevels,
        contextWindow: 8192,
        input: ["text"],
        cost: { input: null, output: null, cacheRead: null, cacheWrite: null },
      };
      return render(
        <ModelFields
          creation
          models={[model]}
          providers={[provider]}
          value={JSON.stringify([model.provider, model.id])}
          thinking={thinking}
          disabled={false}
          change={() => {}}
        />,
      );
    };
    const levels: ThinkingLevel[] = ["off", "low", "medium", "high"];
    expect(renderLevels(levels, "high").match(/type="radio"/g)).toHaveLength(4);
    for (const level of ["xhigh", "max"] as const) {
      levels.push(level);
      const html = renderLevels(levels, level);
      expect(html.match(/role="combobox"/g)).toHaveLength(2);
      expect(html).not.toContain('type="radio"');
      expect(html).toContain(createTranslator(language)(`models.thinking.${level}`));
    }
  });

  it("keeps previews in the UI palettes independent of the document theme", () => {
    const html = render(<AppearanceControls previews disabled={false} onChange={() => {}} />);
    expect(html).toContain('data-setup-preview="light"');
    expect(html.match(/role="img" data-setup-preview="dark"/g)).toHaveLength(1);
    expect(html).toContain('[data-setup-preview="light"]');
    expect(html).toContain('[data-setup-preview="dark"]');
  });
  it("shows only the key hint, password input and explicit environment import", () => {
    const html = render(<ProviderForm provider={provider} task={task} refresh={async () => {}} />);
    expect(html).toContain("已保存 · 末尾 4 位 1234");
    expect(html).toContain('data-tone="neutral"');
    expect(html).not.toContain('data-tone="ok"');
    expect(html).toContain('type="password"');
    expect(html).toContain('value=""');
    expect(html).toContain("OPENAI_API_KEY");
    expect(html).toContain("导入");
    expect(html).not.toContain("fake-key");
  });
  it.each(["zh", "en"] as const)(
    "keeps a neutral saved chip on unrelated task errors without showing connected or not connected in %s",
    (language) => {
      context.language = language;
      const t = createTranslator(language);
      const html = render(
        <ProviderForm
          provider={provider}
          task={{ ...task, error: t("errors.provider_rejected") }}
          refresh={async () => {}}
        />,
      );
      expect(html).toContain('data-tone="neutral"');
      expect(html).toContain(`>${t("setup.saved")}<`);
      expect(html).not.toContain('data-tone="danger"');
      expect(html).not.toContain(`>${t("auth.state.notConnected")}<`);
      expect(html).not.toContain(`>${t("auth.state.connected")}<`);
      expect(html).toContain('role="alert"');
    },
  );
  it("disables credential entry when safe storage has failed", () => {
    const html = render(
      <ProviderForm
        provider={provider}
        task={{ ...task, blocked: true, error: "这台电脑没有系统密钥库，Key 无法安全保存。" }}
        refresh={async () => {}}
      />,
    );
    expect(html.match(/<input[^>]*type="password"[^>]*>/)?.[0]).toContain("disabled");
    expect(html).toContain('role="alert"');
  });
  it.each(["oauth", "cloud"] as const)(
    "renders %s as coming soon without credential inputs",
    (auth) => {
      const html = render(
        <ProviderForm
          provider={{ ...provider, auth, configured: false, available: false, keyHint: undefined }}
          task={task}
          refresh={async () => {}}
        />,
      );
      expect(html).toContain("即将支持");
      expect(html).not.toContain('type="password"');
      expect(html).not.toContain("保存并测试");
    },
  );
  it("renders the custom interface picker, compatibility choices and manual model fallback", () => {
    const html = render(
      <ProviderForm
        provider={{
          ...provider,
          id: "new-custom",
          auth: "custom",
          configured: false,
          keyHint: undefined,
        }}
        task={task}
        refresh={async () => {}}
      />,
    );
    // The closed application picker renders its selection; options mount when opened.
    expect(html).toContain('role="combobox"');
    expect(html).toContain("OpenAI Chat Completions");
    expect(html).toContain("手动添加模型");
    expect(html).toContain("用 system 角色代替 developer 角色");
    expect(html).toContain("不发送思考强度参数");
    expect(html).toContain("清空已保存请求头");
  });
});

it("matches the reviewed console defaults and excludes unselected or unknown scopes", () => {
  const expected = JSON.parse(
    readFileSync(
      new URL("../../../../../../docs/guide/zh/Botler-feishu/scopes.json", import.meta.url),
      "utf8",
    ),
  );
  expect(feishuManifest(standardPermissions, [])).toEqual(expected);
  expect(feishuManifest([], ["im:chat.members:read"]).scopes.tenant).toContain(
    "im:chat.members:read",
  );
  expect(feishuManifest(["groups"], ["im:resource", "other"]).scopes.user).toEqual([
    "im:chat.members:read",
    "im:chat:read",
  ]);
  expect(feishuManifest([], ["other"]).scopes.tenant).toEqual(expected.scopes.tenant);
});

it("keeps the owner's personal groups and arbitrary prompts out of the local bot group lookup", () => {
  expect(asksForBotGroups("列出你所在的群")).toBe(true);
  expect(asksForBotGroups("List your Feishu groups.")).toBe(true);
  expect(asksForBotGroups("列出我加入的群")).toBe(false);
  expect(asksForBotGroups("列出你所在的群并发消息")).toBe(false);
});
