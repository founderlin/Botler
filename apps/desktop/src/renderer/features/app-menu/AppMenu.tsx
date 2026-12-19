import { ChatFontSizeSchema } from "@pibot/protocol";
import { useNavigation, useRpc, useSettings } from "@pibot/renderer-kit";
import {
  Avatar,
  Button,
  Icon,
  type IconName,
  IconTile,
  SegmentedControl,
  type Tone,
} from "@pibot/ui";
import { useState } from "react";
import { languageSegmentControl } from "../settings/language-options.ts";
import { AboutYouMenuItem } from "./AboutYouMenuItem.tsx";
import { AppDialog } from "./AppDialog.tsx";
import { AboutPanel, FeedbackPanel } from "./AppPanels.tsx";
import { AvatarUpload } from "./AvatarUpload.tsx";
import styles from "./app-menu.module.css";
import { ConversationImportDialog } from "./conversation-import/ConversationImportDialog.tsx";
import { MenuPopover } from "./MenuPopover.tsx";
import { UpdatesPanel } from "./UpdatesPanel.tsx";

type Panel = "profile" | "about" | "feedback" | "updates";
type MenuPanel = Panel | "conversation-import";
/** One colour per destination, shared by the menu tile and its dialog's mark. */
const marks: Record<Panel, { icon: IconName; tone: Exclude<Tone, "neutral" | "red"> }> = {
  profile: { icon: "user", tone: "violet" },
  about: { icon: "info", tone: "violet" },
  feedback: { icon: "message", tone: "orange" },
  updates: { icon: "refresh", tone: "green" },
};
export function AppMenu() {
  const { t, language, settings, update, availableLanguagePacks = [] } = useSettings(),
    { peer } = useRpc(),
    { openSettings } = useNavigation();
  const languageControl = languageSegmentControl({
    setting: settings?.language,
    resolvedLanguage: language,
    packs: availableLanguagePacks,
    systemLabel: t("language.system"),
    zhLabel: t("language.zh"),
    enLabel: t("language.en"),
  });
  const [menu, setMenu] = useState<{ opener: HTMLElement; x: number; y: number }>(),
    [panel, setPanel] = useState<MenuPanel>();
  const profile = (size: number) =>
    settings?.userAvatar ? (
      <Avatar size={size} image={settings.userAvatar} label={t("appMenu.profile")} />
    ) : (
      <span className={styles.profileIcon} style={{ width: size, height: size }}>
        <Icon name="user" size={Math.round(size * 0.52)} />
      </span>
    );
  const show = (next: MenuPanel) => {
    setMenu(undefined);
    setPanel(next);
  };
  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        aria-label={t("appMenu.title")}
        title={t("appMenu.title")}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setMenu(
            menu ? undefined : { opener: event.currentTarget, x: rect.left, y: rect.top - 360 },
          );
        }}
      >
        {profile(36)}
      </button>
      {menu && (
        <MenuPopover {...menu} close={() => setMenu(undefined)}>
          <Button
            variant="ghost"
            role="menuitem"
            className={styles.profile}
            onClick={() => show("profile")}
          >
            {profile(38)}
            <span>
              {t("appMenu.profile")}
              <small>{t("appMenu.editAvatar")}</small>
            </span>
          </Button>
          {/* Language and appearance are switched often enough to sit one click from the avatar. */}
          <div className={styles.prefs}>
            <div className={styles.pref}>
              <span>{t("language.label")}</span>
              <SegmentedControl
                label={t("language.label")}
                disabled={!peer}
                value={languageControl.value}
                options={languageControl.options}
                onValueChange={(next) => void update({ language: next })}
              />
            </div>
            <div className={styles.pref}>
              <span>{t("theme.label")}</span>
              <SegmentedControl
                label={t("theme.label")}
                disabled={!peer}
                value={settings?.theme ?? "system"}
                options={(["system", "light", "dark"] as const).map((value) => ({
                  value,
                  label: t(`theme.${value}`),
                }))}
                onValueChange={(theme) => void update({ theme })}
              />
            </div>
            <div className={styles.pref}>
              <span>{t("chatFont.label")}</span>
              <SegmentedControl
                label={t("chatFont.label")}
                disabled={!peer}
                value={settings?.chatFontSize ?? "medium"}
                options={ChatFontSizeSchema.options.map((value) => ({
                  value,
                  label: t(`chatFont.${value}`),
                }))}
                onValueChange={(chatFontSize) => void update({ chatFontSize })}
              />
            </div>
          </div>
          <div className={styles.separator} />
          <Button
            variant="ghost"
            role="menuitem"
            onClick={() => {
              setMenu(undefined);
              openSettings("general");
            }}
          >
            <IconTile icon="settings" tone="blue" size="sm" />
            {t("settings.title")}
          </Button>
          <AboutYouMenuItem close={() => setMenu(undefined)} />
          <Button
            variant="ghost"
            role="menuitem"
            disabled={!peer}
            onClick={() => show("conversation-import")}
          >
            <IconTile icon="download" tone="teal" size="sm" />
            {t("conversationImport.title")}
          </Button>
          <Button variant="ghost" role="menuitem" onClick={() => show("about")}>
            <IconTile icon="info" tone="violet" size="sm" />
            {t("appMenu.about")}
          </Button>
          <Button variant="ghost" role="menuitem" onClick={() => show("feedback")}>
            <IconTile icon="message" tone="orange" size="sm" />
            {t("appMenu.feedback")}
          </Button>
          <div className={styles.separator} />
        </MenuPopover>
      )}
      <ConversationImportDialog
        open={panel === "conversation-import"}
        close={() => setPanel(undefined)}
      />
      {panel && panel !== "conversation-import" && (
        <AppDialog
          title={t(`appMenu.${panel}`)}
          mark={panel === "profile" ? undefined : marks[panel]}
          close={() => setPanel(undefined)}
        >
          {panel === "about" && <AboutPanel />}
          {panel === "feedback" && <FeedbackPanel />}
          {panel === "updates" && <UpdatesPanel />}
          {panel === "profile" && (
            <>
              <div className={styles.brand}>{profile(80)}</div>
              <AvatarUpload
                image={settings?.userAvatar}
                disabled={!peer}
                change={async (userAvatar) => {
                  await update({ userAvatar });
                  return true;
                }}
              />
            </>
          )}
        </AppDialog>
      )}
    </>
  );
}
