import { join } from "node:path";
import type { BotlerLogo } from "@pibot/protocol";
import { app, nativeImage } from "electron";

export function botlerImage(logo: BotlerLogo = "hat") {
  return nativeImage.createFromPath(
    join(app.getAppPath(), "resources", "botler", `botler-${logo}.png`),
  );
}

// The sandboxed status windows can only display inline PNGs. Scale once per
// selection instead of re-encoding the artwork on every pointer movement.
export function createStatusAvatar() {
  let last: BotlerLogo | undefined;
  let image: string | null = null;
  return (
    avatar: { shape: string; color: string; eyes: string; image: string | null },
    logo: BotlerLogo = "hat",
  ) => {
    if (avatar.image) return avatar;
    if (last !== logo) {
      const art = botlerImage(logo);
      image = art.isEmpty() ? null : art.resize({ width: 78, quality: "best" }).toDataURL();
      last = logo;
    }
    return { ...avatar, image };
  };
}

export function botlerMenuBarImage(resourcesDir: string, logo: BotlerLogo = "hat") {
  const selected = nativeImage.createFromPath(join(resourcesDir, `tray-${logo}Template.png`));
  const icon = selected.isEmpty()
    ? nativeImage.createFromPath(join(resourcesDir, "trayTemplate-18.png"))
    : selected;
  // AppKit picks the foreground for the menu bar on each display, including selection.
  icon.setTemplateImage(true);
  return icon;
}

export function setBotlerDockIcon(logo?: BotlerLogo) {
  if (process.platform !== "darwin") return;
  const icon = nativeImage.createFromPath(
    join(app.getAppPath(), "resources", "botler", `dock-${logo ?? "hat"}.png`),
  );
  if (!icon.isEmpty()) app.dock?.setIcon(icon);
}
