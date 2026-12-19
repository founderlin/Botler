import type { Settings } from "@pibot/protocol";
import {
  SettingsPage,
  SettingsRow,
  SettingsSection,
  TaskStatus,
  useRpc,
  useSettings,
  useTask,
} from "@pibot/renderer-kit";
import { SegmentedControl, Switch } from "@pibot/ui";
import { LoginStartRow } from "../background/LoginStartRow.tsx";
import { logos } from "../botler/brand.tsx";
import styles from "./dialog.module.css";
import { languageSegmentControl } from "./language-options.ts";
import { requirePeer } from "./operations.ts";

// Same order as the language choices, so "follow system" always comes first.
const THEMES = ["system", "light", "dark"] as const;

export function GeneralSettings() {
  const { peer } = useRpc();
  const { t, language, settings, update, availableLanguagePacks = [] } = useSettings();
  const task = useTask();
  const disabled = task.busy || !peer;
  const change = (patch: Partial<Settings>) =>
    void task.run(async () => {
      requirePeer(peer);
      await update(patch);
    });
  const languageControl = languageSegmentControl({
    setting: settings?.language,
    resolvedLanguage: language,
    packs: availableLanguagePacks,
    systemLabel: t("language.system"),
    zhLabel: t("language.zh"),
    enLabel: t("language.en"),
  });
  return (
    <SettingsPage>
      <TaskStatus task={task} />
      <SettingsSection title={t("settings.languageTheme")}>
        <SettingsRow
          icon="image"
          tone="neutral"
          label={t("botler.appearance")}
          note={t("botler.appearanceNote")}
        >
          <fieldset className={styles.logos} aria-label={t("botler.appearance")}>
            {(["hat", "bull", "horse"] as const).map((logo) => (
              <button
                key={logo}
                type="button"
                title={t(`botler.${logo}`)}
                disabled={disabled}
                aria-pressed={logo === (settings?.botlerLogo ?? "hat")}
                onClick={() => change({ botlerLogo: logo })}
              >
                <img alt={t(`botler.${logo}`)} src={logos[logo]} width={36} height={36} />
              </button>
            ))}
          </fieldset>
        </SettingsRow>
        <SettingsRow icon="globe" tone="blue" label={t("language.label")} note={t("language.note")}>
          <SegmentedControl
            label={t("language.label")}
            disabled={disabled}
            value={languageControl.value}
            options={languageControl.options}
            onValueChange={(next) => change({ language: next })}
          />
        </SettingsRow>
        <SettingsRow
          icon="moon"
          tone="violet"
          label={t("theme.label")}
          note={t("settings.themeNote")}
        >
          <SegmentedControl
            label={t("theme.label")}
            disabled={disabled}
            value={settings?.theme ?? "system"}
            options={THEMES.map((value) => ({ value, label: t(`theme.${value}`) }))}
            onValueChange={(theme) => change({ theme })}
          />
        </SettingsRow>
      </SettingsSection>
      <SettingsSection title={t("settings.startup")}>
        <LoginStartRow disabled={disabled} />
        <SettingsRow
          icon="pin"
          tone="teal"
          label={t("settings.showTrayIcon")}
          note={t("settings.showTrayIconNote")}
        >
          <Switch
            label={t("settings.showTrayIcon")}
            checked={settings?.showTrayIcon ?? false}
            disabled={disabled}
            onCheckedChange={(showTrayIcon) => change({ showTrayIcon })}
          />
        </SettingsRow>
      </SettingsSection>
    </SettingsPage>
  );
}
