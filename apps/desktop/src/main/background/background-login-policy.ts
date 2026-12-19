import type { BackgroundPreferences, IndependentBackgroundState } from "@pibot/protocol/background";
import type { createBackgroundManagement } from "./background-management.ts";

type Management = IndependentBackgroundState["management"];

/** Repair a previously enabled login item and record the profile’s default once. */
export async function applyLoginPolicy(options: {
  preferences: BackgroundPreferences;
  management: ReturnType<typeof createBackgroundManagement>;
  write(value: BackgroundPreferences): Promise<BackgroundPreferences>;
}): Promise<{
  preferences: BackgroundPreferences;
  management: Management;
}> {
  let management = await options.management.query();
  let preferences = options.preferences;
  if (!management.available) return { preferences, management };
  if (preferences.startAtLogin && !management.enabled) {
    await options.management.register(AbortSignal.timeout(20_000));
    management = await options.management.query();
  }
  if (preferences.loginDefaultApplied !== true)
    preferences = await options.write({ ...preferences, loginDefaultApplied: true });
  return { preferences, management };
}
