import type { Language } from "@pibot/i18n";
import type { Logger } from "@pibot/observability";
import {
  DESKTOP_UPDATES_CHANNEL,
  DesktopUpdateActionSchema,
  type DesktopUpdateState,
} from "@pibot/protocol";
import { app, type BrowserWindow, ipcMain } from "electron";
import type { UpdateChannel } from "./app-updater.ts";

/**
 * Local Botler packages have no configured update service.
 */
export function startAppUpdates(options: {
  window: BrowserWindow;
  logger: Logger;
  /** Keeps the last day the first-today update check was counted. */
  dataDir: string;
  /** macOS packaged GUI only: true when `dataDir` held pre-0.2.2 data before this launch. */
  priorPreNotarizedData?: boolean;
  /** The AppImage runtime's APPIMAGE variable, read by the entry point. */
  appImage: string | undefined;
  /** Optional update channel override (PIBOT_UPDATE_CHANNEL=rc for release-candidate tests). */
  channel?: UpdateChannel;
  /** The UI language in use, for the Windows 「正在更新」 window. */
  language(): Language;
  /** %SystemRoot%, read by the entry point; Windows only. */
  systemRoot: string | undefined;
  shutdown(): Promise<boolean>;
}) {
  const { window } = options;
  const state: DesktopUpdateState = {
    phase: "idle",
    currentVersion: app.getVersion(),
    installable: false,
    reason: "unsupported_copy",
    notice: false,
  };
  ipcMain.handle(DESKTOP_UPDATES_CHANNEL, (event, value: unknown) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame)
      throw new Error("updates_unavailable");
    DesktopUpdateActionSchema.parse(value);
    return state;
  });
  const dispose = () => {
    app.off("will-quit", dispose);
    ipcMain.removeHandler(DESKTOP_UPDATES_CHANNEL);
  };
  app.once("will-quit", dispose);
  return {
    setProxy: async (_url: string | null | undefined) => {},
    installPending: () => false,
    dispose,
  };
}
