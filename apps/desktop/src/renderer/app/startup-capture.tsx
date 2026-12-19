import { useSettings } from "@pibot/renderer-kit";
import { useEffect } from "react";
import { useStartupDisplay } from "./startup-display.tsx";

// Only persist settings needed before the live workspace is available.
export function StartupCapture() {
  const { settings } = useSettings();
  const cleared = useStartupDisplay()?.cleared;
  const { language, theme, botlerLogo } = settings ?? {};
  useEffect(() => {
    if (cleared || !language || !theme) return;
    void window.pibotStartup
      ?.save({ version: 2, language, theme, botlerLogo: botlerLogo ?? "hat" })
      .catch(() => {
        // A cache miss must not block the live workspace or a settings change.
      });
  }, [cleared, language, theme, botlerLogo]);
  return null;
}
