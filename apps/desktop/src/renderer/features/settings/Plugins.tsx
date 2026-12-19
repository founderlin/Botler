import { FeishuScopes, type WorkPermission } from "@pibot/protocol";
import { SettingsSection, useNavigation, useRpc, useRpcEvent, useT } from "@pibot/renderer-kit";
import { Button, Icon } from "@pibot/ui";
import { useEffect, useState } from "react";
import { useFeishuAccess } from "../botler/FeishuDesk.tsx";
import styles from "./plugins.module.css";

export function Plugins() {
  const t = useT();
  const { peer } = useRpc();
  const { openSettings } = useNavigation();
  const [revision, refresh] = useState(0);
  const [status, setStatus] = useState<"connected" | "connecting" | "off" | "error">();
  useRpcEvent("channels.changed", () => refresh((n) => n + 1));
  // biome-ignore lint/correctness/useExhaustiveDependencies: channel events invalidate the account snapshot.
  useEffect(() => {
    if (!peer) return;
    const controller = new AbortController();
    const { signal } = controller;
    void peer.call("channels.list", {}, { signal }).then(
      ({ accounts }) => {
        if (signal.aborted) return;
        const bots = accounts.filter((a) => a.platform === "feishu" && a.enabled);
        setStatus(
          bots.some((a) => a.status === "connected")
            ? "connected"
            : bots.some((a) => a.status === "connecting")
              ? "connecting"
              : bots.length
                ? "error"
                : "off",
        );
      },
      () => {
        if (!signal.aborted) setStatus("error");
      },
    );
    return () => controller.abort();
  }, [peer, revision]);
  return (
    <SettingsSection title={t("botler.plugins.connectors")}>
      <button
        type="button"
        className={styles.plugin}
        onClick={() => openSettings("remote", "messaging")}
      >
        <span className={styles.mark}>
          <Icon name="message" size={21} />
        </span>
        <span className={styles.text}>
          <strong>{t("botler.feishu")}</strong>
          <small>{t("botler.plugins.summary")}</small>
        </span>
        <small className={styles.state} data-active={status === "connected"}>
          {status ? t(`channels.status.${status}`) : t("common.loading")}
        </small>
        <Icon name="chevronRight" size={16} />
      </button>
    </SettingsSection>
  );
}

const permissions = Object.keys(FeishuScopes) as WorkPermission[];
export const standardPermissions = permissions.filter((p) => p !== "rooms" && p !== "cancel");
const tenant = [
  "im:message.group_at_msg:readonly",
  "im:message.group_msg",
  "im:message.p2p_msg:readonly",
  "im:message:readonly",
  "im:message:send_as_bot",
];
const extras = ["contact:user.base:readonly", "im:resource", "im:chat.members:read"] as const;
export function feishuManifest(selected: WorkPermission[], optional: string[]) {
  return {
    scopes: {
      tenant: [...tenant, ...extras.filter((s) => optional.includes(s))].sort(),
      user: [...new Set(selected.flatMap((p) => FeishuScopes[p].split(" ")))].sort(),
    },
  };
}

export function FeishuPermissions({ paired }: { paired: boolean }) {
  const { t, access, connected, working, notice, updateAccess, recheck } = useFeishuAccess();
  const [selected, select] = useState<WorkPermission[]>(standardPermissions);
  const [optional, setOptional] = useState<string[]>([]);
  const [copy, setCopy] = useState<"copied" | "copyError">();
  const active = permissions.filter((p) => access[p]?.status === "connected");
  const pending = permissions.filter((p) => access[p]?.status === "connecting");
  const missing = selected.filter((p) => !active.includes(p));
  const issue = missing.find(
    (p) => access[p] && access[p]?.status !== "offline" && !pending.includes(p),
  );
  const disabled = working || pending.length > 0;
  const manifest = JSON.stringify(feishuManifest([...selected, ...active], optional), null, 2);
  const copyPermissions = async () => {
    try {
      await navigator.clipboard.writeText(manifest);
      setCopy("copied");
    } catch {
      setCopy("copyError");
    }
  };
  return (
    <SettingsSection title={t("botler.fs.permissions")}>
      <div className={styles.panel}>
        <div className={styles.row}>
          <div className={styles.text}>
            <strong>{connected?.name || t("botler.fs.personal")}</strong>
            <small>
              {t("botler.plugins.progress", { count: active.length, total: permissions.length })}
            </small>
          </div>
          {pending.length ? (
            <Button
              variant="secondary"
              disabled={working}
              onClick={() => void updateAccess(pending, "disconnect")}
            >
              {t("channels.cancel")}
            </Button>
          ) : missing.length ? (
            <Button
              disabled={!paired || working || !Object.keys(access).length}
              onClick={() => void updateAccess(missing, "connect")}
            >
              {t("botler.plugins.authorize", { count: missing.length })}
            </Button>
          ) : (
            active.length > 0 && (
              <Button
                variant="secondary"
                disabled={working}
                onClick={() => void updateAccess(active, "disconnect")}
              >
                {t("botler.feishu.disconnect")}
              </Button>
            )
          )}
        </div>
        <small>{t("botler.fs.privacy")}</small>
        {!paired && <small role="status">{t("botler.plugins.pair")}</small>}
        {pending.length > 0 && <small role="status">{t("botler.feishu.state.connecting")}</small>}
        {issue && (
          <small role="alert">
            {t(`botler.feishu.state.${access[issue]?.status ?? "failed"}`)}
          </small>
        )}
        {notice && (
          <div className={styles.row} role="alert">
            <small>{t(`botler.fs.result.${notice}`)}</small>
            <Button variant="ghost" onClick={() => recheck.current()}>
              {t("channels.retry")}
            </Button>
          </div>
        )}
        <details open={!!issue || undefined}>
          <summary>{t("botler.plugins.choose")}</summary>
          {permissions.map((p) => {
            const state = access[p]?.status;
            return (
              <div key={p} className={styles.choice}>
                <label>
                  <input
                    type="checkbox"
                    disabled={disabled || active.includes(p)}
                    checked={selected.includes(p) || active.includes(p)}
                    onChange={(e) => {
                      select(e.target.checked ? [...selected, p] : selected.filter((k) => k !== p));
                      setCopy(undefined);
                    }}
                  />
                  <span className={styles.text}>
                    {t(`botler.fs.perm.${p}`)}
                    <small>{t(`botler.feishu.scope.${p}`)}</small>
                    {state && state !== "offline" && state !== "connecting" && (
                      <small>{t(`botler.feishu.state.${state}`)}</small>
                    )}
                  </span>
                </label>
                {active.includes(p) && (
                  <Button
                    variant="ghost"
                    disabled={disabled}
                    onClick={() => void updateAccess([p], "disconnect")}
                  >
                    {t("botler.feishu.disconnect")}
                  </Button>
                )}
              </div>
            );
          })}
        </details>
        <details open={!paired || undefined}>
          <summary>{t("botler.plugins.console")}</summary>
          <div className={styles.guide}>
            <small>{t("botler.plugins.import")}</small>
            {extras.map((scope, i) => (
              <label key={scope}>
                <input
                  type="checkbox"
                  checked={optional.includes(scope)}
                  onChange={(e) => {
                    setOptional(
                      e.target.checked ? [...optional, scope] : optional.filter((s) => s !== scope),
                    );
                    setCopy(undefined);
                  }}
                />
                {t(
                  i === 2
                    ? "botler.pilot.members"
                    : i
                      ? "botler.plugins.files"
                      : "botler.plugins.names",
                )}
              </label>
            ))}
            <div className={styles.row}>
              <Button variant="secondary" onClick={() => void copyPermissions()}>
                <Icon name="copy" size={14} />
                {t("botler.plugins.copy")}
              </Button>
              {copy && <small role="status">{t(`botler.plugins.${copy}`)}</small>}
            </div>
            {copy === "copyError" && <pre>{manifest}</pre>}
            <small>{t("channels.wizard.feishu.publish")}</small>
          </div>
        </details>
      </div>
    </SettingsSection>
  );
}
