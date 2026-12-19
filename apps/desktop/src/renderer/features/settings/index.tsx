import { ChannelsSettingsPage } from "@pibot/channels/ui";
import {
  SETTINGS_SECTIONS,
  type SettingsSectionId,
  type SettingsTarget,
  useNavigation,
  useSettingsDialog,
  useT,
} from "@pibot/renderer-kit";
import { CloseButton, Icon, Logo } from "@pibot/ui";
import { useId, useLayoutEffect, useRef } from "react";
import { LoginStartRow } from "../background/LoginStartRow.tsx";
import { CodexSettings } from "./CodexSettings.tsx";
import styles from "./dialog.module.css";
import { GeneralSettings } from "./general.tsx";
import { FeishuPermissions, Plugins } from "./Plugins.tsx";

const destinations = {
  remote: { icon: "puzzle", label: "botler.plugins" },
  models: { icon: "bolt", label: "botler.model" },
  general: { icon: "settings", label: "settings.general" },
} as const;

export function SettingsScreen({
  section: requested,
  target,
  onClose,
}: {
  section: SettingsSectionId;
  target?: SettingsTarget;
  onClose(): void;
}) {
  const t = useT();
  const titleId = useId();
  const { openSettings } = useNavigation();
  const { dialog, closing, close, trapFocus } = useSettingsDialog(onClose);
  const section = requested === "models" || requested === "remote" ? requested : "general";
  const connector = section === "remote" && target === "messaging";
  const scroll = useRef<HTMLDivElement>(null);
  const navigation = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the connector shares its section with the plugin list.
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
    navigation.current
      ?.querySelector(`[data-section="${section}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [section, connector]);
  return (
    <dialog
      ref={dialog}
      // biome-ignore lint/a11y/noRedundantRoles: Keep the product's explicit dialog accessibility contract.
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      className={styles.dialog}
      data-closing={closing || undefined}
      onKeyDown={trapFocus}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          close();
      }}
    >
      <div className={styles.root}>
        <nav ref={navigation} className={styles.nav} aria-label={t("settings.title")}>
          <div className={styles.brand}>
            <Logo size={34} />
            <div>
              <strong>{t("appMenu.productName")}</strong>
              <span>{t("botler.connections")}</span>
            </div>
          </div>
          {SETTINGS_SECTIONS.map((item) => (
            <button
              type="button"
              key={item}
              data-section={item}
              className={styles.navItem}
              aria-current={section === item ? "page" : undefined}
              onClick={() => openSettings(item)}
            >
              <Icon name={destinations[item].icon} size={17} />
              {t(destinations[item].label)}
            </button>
          ))}
        </nav>
        <div className={styles.main}>
          {/* The close button lives in this fixed header so it never floats over content. */}
          <header className={styles.header}>
            <h1 id={titleId} tabIndex={-1} data-dialog-initial-focus className={styles.heading}>
              {connector ? (
                <>
                  <button
                    type="button"
                    className={styles.back}
                    onClick={() => openSettings("remote")}
                  >
                    <Icon name="back" size={16} />
                    {t("botler.plugins")}
                  </button>
                  {t("botler.feishu")}
                </>
              ) : (
                t(destinations[section].label)
              )}
            </h1>
            <CloseButton label={t("setup.close")} onClick={close} />
          </header>
          <div className={styles.scroll} data-settings-scroll ref={scroll}>
            <div className={styles.content}>
              {section === "general" && <GeneralSettings />}
              {section === "models" && <CodexSettings />}
              {section === "remote" && !connector && <Plugins />}
              {connector && (
                <ChannelsSettingsPage
                  systemAccess={<LoginStartRow disabled={false} keychainOnly />}
                  personalAccess={(paired) => <FeishuPermissions paired={paired} />}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
