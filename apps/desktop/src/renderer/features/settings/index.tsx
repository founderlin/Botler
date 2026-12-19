// Hosts the desktop settings navigation and selected settings page.
import { ComputerUseSettings } from "@pibot/computer-use/ui";
import { ModelsSettings } from "@pibot/models/ui";
import {
  SETTINGS_SECTIONS,
  type SettingsSectionId,
  type SettingsTarget,
  useNavigation,
  useSettingsDialog,
  useT,
} from "@pibot/renderer-kit";
import { CloseButton, Icon, type IconName, Logo } from "@pibot/ui";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { BrowserSettings } from "./browser.tsx";
import styles from "./dialog.module.css";
import { GeneralSettings } from "./general.tsx";
import { PermissionsSettings } from "./permissions/permissions.tsx";
import { RemoteAccessSettings } from "./RemoteAccessSettings.tsx";
import { ScheduleSettings } from "./ScheduleSettings.tsx";
import { SearchSettings, SearchSettingsEntry } from "./search-settings.tsx";

const icons: Record<SettingsSectionId, IconName> = {
  general: "settings",
  models: "key",
  permissions: "shield",
  computer: "hand",
  routines: "clock",
  remote: "phone",
  browser: "globe",
};

export function SettingsScreen({
  section,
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
  const [dirty, setDirty] = useState(false);
  const [modelsVisited, setModelsVisited] = useState(section === "models");
  const scroll = useRef<HTMLDivElement>(null);
  const navigation = useRef<HTMLElement>(null);
  // The model form stays mounted to preserve unsaved provider edits.
  useLayoutEffect(() => {
    if (scroll.current && !target) scroll.current.scrollTop = 0;
    navigation.current
      ?.querySelector(`[data-section="${section}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [section, target]);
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
        if (event.target !== event.currentTarget || dirty) return;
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
              onClick={() => {
                if (item === "models") setModelsVisited(true);
                openSettings(item);
              }}
            >
              <Icon name={icons[item]} size={17} />
              {t(`settings.${item}`)}
            </button>
          ))}
        </nav>
        <div className={styles.main}>
          {/* The close button lives in this fixed header so it never floats over content. */}
          <header className={styles.header}>
            <h1 id={titleId} tabIndex={-1} data-dialog-initial-focus className={styles.heading}>
              {t(`settings.${section}`)}
            </h1>
            <CloseButton label={t("setup.close")} onClick={close} />
          </header>
          <div className={styles.scroll} data-settings-scroll ref={scroll}>
            <div className={styles.content}>
              {section === "general" && (
                <GeneralSettings showNetworkProxy={target === "network-proxy"} />
              )}
              {section === "computer" && <ComputerUseSettings />}
              {section === "routines" && <ScheduleSettings />}
              {section === "remote" && (
                <RemoteAccessSettings
                  initialTab={target === "messaging" ? "messaging" : "devices"}
                />
              )}
              {section === "browser" && <BrowserSettings />}
              {section === "permissions" && (
                <PermissionsSettings
                  key={target}
                  target={target === "passwords" || target === "direct-runs" ? target : undefined}
                />
              )}
              {(modelsVisited || section === "models") && (
                <div hidden={section !== "models"}>
                  <ModelsSettings
                    active={section === "models"}
                    searchEntry={(open) => <SearchSettingsEntry onOpen={open} />}
                    searchSettings={<SearchSettings embedded />}
                    target={section === "models" && target === "pi-model" ? target : undefined}
                    onDirtyChange={setDirty}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
