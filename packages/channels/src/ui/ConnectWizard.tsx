import type { ChannelAccount, ChannelCredentials, ChannelFailure } from "@pibot/channels-contract";
import { Overlay, SettingsLine, useSettings } from "@pibot/renderer-kit";
import { Button, TextField } from "@pibot/ui";
import { useState } from "react";
import styles from "./channels.module.css";
import { parseChannelFailure } from "./use-channels.ts";

interface ConnectWizardProps {
  busy: boolean;
  onConnect(credentials: ChannelCredentials): Promise<ChannelAccount>;
  onClose(): void;
}

export function ConnectWizard({ busy, onConnect, onClose }: ConnectWizardProps) {
  const { t } = useSettings();
  const platform = t("botler.feishu");
  const [failure, setFailure] = useState<ChannelFailure>();
  const [submitting, setSubmitting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [appId, setAppId] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const disabled = busy || submitting || !appId.trim() || !appSecret.trim();
  const submit = async () => {
    if (disabled) return;
    setSubmitting(true);
    setFailure(undefined);
    try {
      await onConnect({
        platform: "feishu",
        appId: appId.trim(),
        appSecret: appSecret.trim(),
        lark: false,
      });
      setConnected(true);
    } catch (error) {
      setFailure(parseChannelFailure(error));
    } finally {
      setAppSecret("");
      setSubmitting(false);
    }
  };
  return (
    <Overlay
      title={t("channels.wizard.title", { platform })}
      icon="message"
      tone="teal"
      busy={submitting}
      close={onClose}
      footer={
        <div className={styles.footerRow}>
          {connected ? (
            <Button onClick={onClose}>{t("channels.done")}</Button>
          ) : (
            <>
              <Button variant="secondary" disabled={submitting} onClick={onClose}>
                {t("channels.cancel")}
              </Button>
              <Button disabled={disabled} onClick={() => void submit()}>
                {t(submitting ? "channels.connecting" : "channels.feishu.confirm")}
              </Button>
            </>
          )}
        </div>
      }
    >
      <div className={styles.wizardBody}>
        {connected ? (
          <>
            <h2 className={styles.stepTitle}>{t("channels.connectedSuccess", { platform })}</h2>
            <p className={styles.stepText}>{t("channels.wizard.feishu.publish")}</p>
            <p className={styles.stepText}>{t("channels.connectedNext", { platform })}</p>
          </>
        ) : (
          <>
            <details className={styles.stepText}>
              <summary>{t("channels.wizard.feishu.step1Title")}</summary>
              <p>{t("channels.wizard.feishu.step1Body")}</p>
              <p>{t("channels.wizard.feishu.step2Body")}</p>
            </details>
            <div className={styles.fieldGroup}>
              <TextField
                label={t("channels.field.feishuAppId")}
                value={appId}
                autoComplete="off"
                spellCheck={false}
                disabled={submitting}
                onChange={(e) => setAppId(e.target.value)}
              />
              <TextField
                label={t("channels.field.feishuAppSecret")}
                type="password"
                value={appSecret}
                autoComplete="off"
                spellCheck={false}
                disabled={submitting}
                onChange={(e) => setAppSecret(e.target.value)}
              />
            </div>
            <p className={styles.stepText}>{t("channels.wizard.credentialsNote")}</p>
            <p className={styles.stepText}>{t("channels.feishu.disclosure")}</p>
            {failure && (
              <SettingsLine role="alert" tone="danger">
                {t(`channels.failure.${failure}`, { platform })}
              </SettingsLine>
            )}
          </>
        )}
      </div>
    </Overlay>
  );
}
