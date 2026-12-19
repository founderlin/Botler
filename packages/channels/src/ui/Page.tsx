import type { ChannelAccount } from "@pibot/channels-contract";
import {
  KeychainErrorCard,
  layoutStyles,
  Overlay,
  SettingsLine,
  SettingsPage,
  SettingsSection,
  useSettings,
} from "@pibot/renderer-kit";
import { Button, Switch } from "@pibot/ui";
import { type ReactNode, useState } from "react";
import { ConnectWizard } from "./ConnectWizard.tsx";
import styles from "./channels.module.css";
import { channelPersonName } from "./names.ts";
import { PeopleAndGroups } from "./PeopleAndGroups.tsx";
import { useChannels } from "./use-channels.ts";

export function ChannelsSettingsPage({
  personalAccess,
  systemAccess,
}: {
  personalAccess?: (paired: boolean) => ReactNode;
  systemAccess?: ReactNode;
}) {
  const { t } = useSettings();
  const channels = useChannels();
  const [connecting, setConnecting] = useState(false);
  const [removingAccount, setRemovingAccount] = useState<ChannelAccount>();

  if (channels.loading) {
    return (
      <SettingsPage>
        <p className={layoutStyles.lead}>{t("channels.feishu.intro")}</p>
        <SettingsLine role="status">{t("channels.loading")}</SettingsLine>
      </SettingsPage>
    );
  }

  const { accounts, people, pairings, conversations } = channels;
  const paired = people.some(
    (p) => p.role === "owner" && accounts.some((a) => a.id === p.accountId && a.enabled),
  );
  const platformName = t("botler.feishu");

  return (
    <SettingsPage>
      <p className={layoutStyles.lead}>{t("channels.feishu.intro")}</p>

      {systemAccess}
      {channels.keychainError && (
        <KeychainErrorCard onRetry={() => void channels.reload()} busy={channels.busy} />
      )}
      {!channels.keychainError && channels.error && (
        <SettingsLine
          role="alert"
          tone="danger"
          action={
            <Button
              variant="secondary"
              disabled={channels.busy}
              onClick={() => void channels.reload()}
            >
              {t("channels.retry")}
            </Button>
          }
        >
          {t("channels.loadFailed")}
        </SettingsLine>
      )}

      <SettingsSection title={t("channels.feishu.bot")}>
        {(accounts.length ? accounts : [undefined]).map((account) => {
          const ownerRecord = people.find((p) => p.role === "owner" && p.accountId === account?.id);
          const owner = ownerRecord ? channelPersonName(t, ownerRecord, account) : undefined;
          const letter = platformName[0];
          const note = !account ? (
            t("channels.tagline.feishu")
          ) : !account.enabled ? (
            <span className={styles.statusLine} role="status">
              <i className={styles.statusDot} data-state="off" aria-hidden="true" />
              {[t("channels.status.off"), account.label].filter(Boolean).join(" · ")}
            </span>
          ) : account.status === "error" ? (
            <span className={`${styles.statusLine} ${styles.errorNote}`} role="alert">
              <i className={styles.statusDot} data-state="error" aria-hidden="true" />
              {account.failure
                ? t(`channels.failure.${account.failure}`, { platform: platformName })
                : t("channels.status.error")}
            </span>
          ) : account.status === "connecting" ? (
            <span className={styles.statusLine} role="status">
              <i className={styles.statusDot} data-state="connecting" aria-hidden="true" />
              {[t("channels.status.connecting"), account.label].filter(Boolean).join(" · ")}
            </span>
          ) : (
            <span className={styles.statusLine} role="status">
              <i className={styles.statusDot} data-state="connected" aria-hidden="true" />
              {[
                t("channels.status.connected"),
                account.label,
                owner
                  ? t("channels.status.ownerLabel", { owner })
                  : t("channels.status.waitingOwner", { platform: platformName }),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          );

          return (
            <div key={account?.id ?? "feishu"} className={styles.platformRow}>
              <span className={styles.platformTile} data-tone="teal" aria-hidden="true">
                {letter}
              </span>
              <div className={styles.rowText}>
                <strong>{platformName}</strong>
                <small>{note}</small>
              </div>
              <div className={styles.rowControl}>
                {!account ? (
                  <Button
                    variant="secondary"
                    disabled={channels.busy}
                    onClick={() => setConnecting(true)}
                  >
                    {t("channels.connect")}
                  </Button>
                ) : (
                  <>
                    {account.status === "error" &&
                      (account.failure === "credentials_invalid" ||
                        account.failure === "permission_missing" ||
                        account.failure === "app_not_published") && (
                        <Button
                          variant="secondary"
                          disabled={channels.busy}
                          onClick={() => setConnecting(true)}
                        >
                          {t("channels.reconnect")}
                        </Button>
                      )}
                    {!account.enabled && (
                      <Button
                        variant="ghost"
                        disabled={channels.busy}
                        onClick={() => setRemovingAccount(account)}
                      >
                        {t("channels.remove")}
                      </Button>
                    )}
                    <Switch
                      label={platformName}
                      checked={account.enabled}
                      disabled={channels.busy}
                      onCheckedChange={(enabled) => void channels.setEnabled(account.id, enabled)}
                    />
                  </>
                )}
              </div>
            </div>
          );
        })}
      </SettingsSection>

      {accounts.some((a) => a.enabled) && !paired && !pairings.length && (
        <SettingsLine>{t("channels.connectedNext", { platform: platformName })}</SettingsLine>
      )}
      {personalAccess?.(
        paired &&
          accounts.some(
            (a) =>
              a.enabled &&
              a.status === "connected" &&
              people.some((p) => p.role === "owner" && p.accountId === a.id),
          ),
      )}
      {!!accounts.length && (
        <PeopleAndGroups
          accounts={accounts}
          pairings={pairings}
          people={people}
          conversations={conversations}
          bots={channels.bots}
          groups={channels.groups}
          busy={channels.busy}
          onResolvePairing={channels.resolvePairing}
          onUpdatePerson={channels.updatePerson}
          onRemovePerson={channels.removePerson}
          onUpdateConversation={channels.updateConversation}
        />
      )}
      {connecting && (
        <ConnectWizard
          busy={channels.busy}
          onConnect={channels.connect}
          onClose={() => setConnecting(false)}
        />
      )}

      {removingAccount && (
        <Overlay
          title={t("channels.remove")}
          icon="trash"
          tone="red"
          busy={channels.busy}
          close={() => setRemovingAccount(undefined)}
          footer={
            <div className={styles.footerRow}>
              <div className={styles.footerActions}>
                <Button
                  variant="secondary"
                  disabled={channels.busy}
                  onClick={() => setRemovingAccount(undefined)}
                >
                  {t("channels.cancel")}
                </Button>
                <Button
                  variant="secondary"
                  className={styles.dangerButton}
                  disabled={channels.busy}
                  onClick={() => {
                    const id = removingAccount.id;
                    setRemovingAccount(undefined);
                    void channels.removeAccount(id);
                  }}
                >
                  {t("channels.remove")}
                </Button>
              </div>
            </div>
          }
        >
          <p className={styles.stepText}>
            {t("channels.removeConfirm", {
              platform: t(`channels.platform.${removingAccount.platform}`),
            })}
          </p>
        </Overlay>
      )}
    </SettingsPage>
  );
}
