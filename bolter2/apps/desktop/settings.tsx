import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Copy,
  Cpu,
  HardDrive,
  MessagesSquare,
  Monitor,
  Moon,
  Plug,
  Settings2,
  Sun,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { bindingCommand, readiness } from "../../packages/feishu/setup.ts";
import type { Snapshot } from "../../packages/protocol/index.ts";
import { copy, type Run } from "./components.tsx";

type SettingsProps = { data: Snapshot; run: Run; busy: boolean };
type CopyAction = "permissions" | "history" | "binding";

function KeychainAccess({ data, busy, run }: SettingsProps) {
  const t = copy(data.language);
  if (!data.keychain) return null;
  const pending = data.keychain === "pending";
  return (
    <div className="item" data-id="keychain">
      <div>
        {t.keychain}
        <p>{pending ? t.keychainPrompt : t.keychainInfo}</p>
      </div>
      {pending ? (
        <button
          type="button"
          disabled={busy}
          className="primary"
          onClick={() => run({ op: "authorizeKeychain" })}
        >
          {t.keychainAllow}
        </button>
      ) : (
        <span className="hint">{t.keychainAuto}</span>
      )}
    </div>
  );
}

function FeishuSettings({ data, run, busy }: SettingsProps) {
  const t = copy(data.language);
  const { project, connection } = data;
  const status = readiness(connection, project);
  const step = data.demo ? 0 : project.owner ? 2 : 1;
  const owner = project.members.find((m) => m.id === project.owner);
  const [disconnect, setDisconnect] = useState(false);
  const appId = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<CopyAction>();
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(undefined), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  function copyButton(action: CopyAction, label: string) {
    return (
      <button
        className={action === "binding" ? "primary" : "soft"}
        type="button"
        disabled={busy}
        onClick={async () => {
          if (await run({ op: "setup", action })) setCopied(action);
        }}
      >
        {copied === action ? <Check /> : <Copy />}
        {copied === action ? t.copied : label}
      </button>
    );
  }
  const consoleButton = (
    <button
      className="external"
      type="button"
      disabled={busy}
      onClick={() => run({ op: "setup", action: "console" })}
    >
      {t.console} <ArrowUpRight />
    </button>
  );
  return (
    <div className="feishu-flow">
      {!project.group || data.demo ? (
        <ol className="steps">
          {[t.connectApp, t.bindOwner, t.chooseGroup].map((label, index) => (
            <li
              key={label}
              aria-current={step === index ? "step" : undefined}
              className={step > index ? "finished" : ""}
            >
              <span>{step > index ? <Check /> : index + 1}</span>
              {label}
            </li>
          ))}
        </ol>
      ) : null}
      {data.demo ? (
        <form
          className="credential"
          onSubmit={(e) => {
            e.preventDefault();
            void run({ op: "connect", appId: appId.current?.value.trim() ?? "" });
          }}
        >
          <p>
            {t.stepOne} {consoleButton}
          </p>
          <label>
            App ID
            <input
              ref={appId}
              aria-label={t.app}
              placeholder="cli_…"
              required
              pattern="cli_[a-zA-Z0-9]{6,80}"
              autoComplete="off"
            />
          </label>
          <div className="secret">
            <strong>App Secret</strong>
            <p>{t.secretHint}</p>
          </div>
          <button className="primary" type="submit" disabled={busy}>
            <Clipboard />
            {busy ? t.busy : t.paste}
          </button>
        </form>
      ) : (
        <>
          <div className="item">
            <div>
              <strong>{project.bot?.name ?? t.linked}</strong>
              <p>{data.appId}</p>
            </div>
            <span className="hint">
              <i className={`dot ${status}`} />
              {t[status]}
            </span>
          </div>
          {status === "awaitOwner" && (
            <div className="setup-info">
              <p>
                {t.guideEvents} {consoleButton}
              </p>
              <strong>{t.codeHint}</strong>
              <div className="line pin">
                <code>{data.pin ? bindingCommand(data.pin) : "—"}</code>
                {data.pin && copyButton("binding", t.confirmCode)}
              </div>
              <div className="line">
                <p>{t.pinHint}</p>
                <button
                  type="button"
                  disabled={busy}
                  className="inline"
                  onClick={() => run({ op: "pair" })}
                >
                  {t.pair}
                </button>
              </div>
              <p>{t.linkHelp}</p>
            </div>
          )}
          {project.owner && (
            <div className="item">
              <span>{t.owner}</span>
              <span>{owner?.name ?? project.owner}</span>
            </div>
          )}
          {project.group && (
            <div className="item">
              <span>{t.project}</span>
              <span>
                {project.name} · {project.members.length}
              </span>
            </div>
          )}
          {project.group && !data.demo && <p className="hint">{t.addProject}</p>}
          {status === "awaitGroup" && (
            <div className="setup-info">
              <strong>{t.selectGroup}</strong>
            </div>
          )}
          {project.owner && (
            <div className="item">
              <span>{t.pairCard}</span>
              <span className="hint">
                {project.cardVerifiedAt ? (
                  <>
                    <Check />
                    {t.appReady}
                  </>
                ) : (
                  t.awaitCallback
                )}
              </span>
            </div>
          )}
          {connection === "connected" && project.owner && !project.cardVerifiedAt && (
            <p className="setup-info">{t.probe}</p>
          )}
          {data.keychain !== "pending" && (
            <div className="item">
              <p>
                {data.checkedAt
                  ? `${t.checked} · ${new Date(data.checkedAt).toLocaleString(data.language)}`
                  : t.checkHint}
              </p>
              <button
                type="button"
                className="soft"
                disabled={busy || connection === "connecting"}
                onClick={() => run({ op: "sync" })}
              >
                {connection === "failed" ? t.reconnect : t.check}
              </button>
            </div>
          )}
        </>
      )}
      <details data-id="feishu-guide">
        <summary>
          <ChevronRight />
          {t.guide}
        </summary>
        <p>{t.guideText}</p>
        <div className="actions">
          {copyButton("permissions", t.permissions)}
          {copyButton("history", t.historyScopes)}
        </div>
        <p>
          {t.guideEvents} {consoleButton}
        </p>
      </details>
      {!data.demo && (
        <details>
          <summary>
            <ChevronRight />
            {t.manage}
          </summary>
          <p>{t.rotateHint}</p>
          <button
            className="soft"
            type="button"
            disabled={busy}
            onClick={() => run({ op: "rotateSecret" })}
          >
            {t.rotate}
          </button>
          {disconnect ? (
            <div className="setup-info">
              <strong>{t.disconnectNotice}</strong>
              <p>{t.confirmUnlink}</p>
              <div className="actions">
                <button type="button" onClick={() => setDisconnect(false)}>
                  {t.cancel}
                </button>
                <button
                  className="danger soft"
                  disabled={busy}
                  type="button"
                  onClick={() => run({ op: "unlink" })}
                >
                  {t.confirmDisconnect}
                </button>
              </div>
            </div>
          ) : (
            <button className="danger" type="button" disabled={busy} onClick={() => setDisconnect(true)}>
              {t.unlink}
            </button>
          )}
        </details>
      )}
    </div>
  );
}

function SubscriptionSettings({ data, busy, run }: SettingsProps) {
  const t = copy(data.language);
  return (
    <>
      <div className="item">
        <div>
          <strong>Codex</strong>
          <p>{data.account ?? t.off}</p>
        </div>
        {data.account && (
          <button type="button" className="soft" disabled={busy} onClick={() => run({ op: "logout" })}>
            {t.logout}
          </button>
        )}
      </div>
      {data.account ? (
        <>
          <label className="item">
            {t.model}
            <select
              value={data.model}
              disabled={busy}
              onChange={(e) => run({ op: "model", name: e.target.value })}
            >
              {data.models.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <div className="item">
            <div>
              {t.used}
              <p>{t.usageHint}</p>
            </div>
            <span>{data.used}</span>
          </div>
          <p className="footnote">{t.privacy}</p>
        </>
      ) : (
        <>
          <p className="footnote">{t.modelHint}</p>
          <div className="actions start">
            <button
              type="button"
              className="primary"
              onClick={() => run({ op: "localLogin" })}
              disabled={busy}
            >
              {t.localLogin}
            </button>
            <button type="button" className="soft" onClick={() => run({ op: "login" })} disabled={busy}>
              {t.login}
            </button>
          </div>
          {busy && <p className="footnote">{t.loginHint}</p>}
        </>
      )}
    </>
  );
}

const connectors = [
  {
    id: "feishu",
    label: "linked",
    description: "appHint",
    Icon: MessagesSquare,
    Panel: FeishuSettings,
    status: (data: Snapshot) => readiness(data.connection, data.project),
  },
] as const;
export type SettingsPage = "general" | "apps" | "intelligence" | (typeof connectors)[number]["id"];
type Props = SettingsProps & {
  initial: SettingsPage;
  close: () => void;
  notice: ReactNode;
  locale: string;
  setLocale: (s: string) => void;
  appearance: string;
  setAppearance: (s: string) => void;
};
export function Settings({
  data,
  run,
  busy,
  initial,
  close,
  appearance,
  setAppearance,
  locale,
  setLocale,
  notice,
}: Props) {
  const t = copy(data.language);
  const [page, setPage] = useState<SettingsPage>(initial);
  const connector = connectors.find((c) => c.id === page);
  const nav = [
    ["general", Settings2],
    ["apps", Plug],
    ["intelligence", Cpu],
  ] as const;
  const views = [
    ["light", Sun],
    ["dark", Moon],
    ["system", Monitor],
  ] as const;
  const heading = connector
    ? t[connector.label]
    : page === "general"
      ? t.general
      : page === "apps"
        ? t.apps
        : t.intelligence;
  return (
    <div className="preferences">
      <nav>
        <h2>{t.settings}</h2>
        {nav.map(([key, Icon]) => (
          <button
            key={key}
            type="button"
            data-id={key}
            aria-current={(connector ? "apps" : page) === key ? "page" : undefined}
            disabled={busy}
            onClick={() => setPage(key)}
          >
            <Icon />
            {t[key]}
          </button>
        ))}
        <div className="spacer" />
        <span className="version">Bolter {data.version}</span>
      </nav>
      <div className="preferences-body">
        <header>
          {connector && (
            <button
              className="icon back"
              type="button"
              data-id="back"
              aria-label={t.apps}
              onClick={() => setPage("apps")}
            >
              <ChevronLeft />
            </button>
          )}
          <h2>{heading}</h2>
          <div className="spacer" />
          <button
            className="icon"
            data-id="close-settings"
            type="button"
            aria-label={t.close}
            onClick={close}
          >
            <X />
          </button>
        </header>
        <section key={page} className="preferences-content">
          {notice}
          {page !== "general" && data.keychain === "pending" && (
            <KeychainAccess data={data} busy={busy} run={run} />
          )}
          {page === "general" && (
            <>
              <div className="item">
                <span>{t.appearance}</span>
                <div className="segmented">
                  {views.map(([key, Icon]) => (
                    <button
                      key={key}
                      data-theme-option={key}
                      type="button"
                      aria-pressed={appearance === key}
                      onClick={() => setAppearance(key)}
                    >
                      <Icon />
                      {t[key]}
                    </button>
                  ))}
                </div>
              </div>
              <label className="item">
                {t.language}
                <select value={locale} onChange={(e) => setLocale(e.target.value)}>
                  <option value="system">{t.system}</option>
                  <option value="zh">中文</option>
                  <option value="en">English</option>
                </select>
              </label>
              <div className="item">
                <div>
                  {t.data}
                  <p>{t.localData}</p>
                </div>
                <span className="hint">
                  <HardDrive />
                  {t.sqlite}
                </span>
              </div>
              <KeychainAccess data={data} busy={busy} run={run} />
              <h3>{t.shortcuts}</h3>
              {[
                [t.newInput, "⌘ N"],
                [t.find, "⌘ F"],
                [t.settings, "⌘ ,"],
              ].map(([label, keys]) => (
                <div key={label} className="key-row">
                  <span>{label}</span>
                  <kbd>{keys}</kbd>
                </div>
              ))}
            </>
          )}
          {page === "apps" && (
            <>
              {connectors.map(({ id, label, description, Icon, status }) => (
                <button
                  key={id}
                  data-id={id}
                  type="button"
                  className="integration"
                  onClick={() => setPage(id)}
                >
                  <span className="app-icon">
                    <Icon />
                  </span>
                  <span>
                    <strong>{t[label]}</strong>
                    <small>
                      {data.demo
                        ? t[description]
                        : [data.project.bot?.name, data.project.name].filter(Boolean).join(" · ") ||
                          t[description]}
                    </small>
                  </span>
                  <span className="hint">
                    <i className={`dot ${status(data)}`} />
                    {t[status(data)]}
                  </span>
                  <ChevronRight />
                </button>
              ))}
              {data.demo && <p className="footnote">{t.connectedHint}</p>}
            </>
          )}
          {connector && <connector.Panel data={data} busy={busy} run={run} />}
          {page === "intelligence" && <SubscriptionSettings data={data} run={run} busy={busy} />}
        </section>
      </div>
    </div>
  );
}
