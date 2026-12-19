/** Legacy deep links resolve to one of the three desktop destinations. */
export const SETTINGS_SECTIONS = ["remote", "models", "general"] as const;
export type SettingsSectionId =
  | (typeof SETTINGS_SECTIONS)[number]
  | "permissions"
  | "computer"
  | "routines"
  | "browser";
