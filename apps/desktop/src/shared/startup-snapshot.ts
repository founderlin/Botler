import { BotlerLogoSchema, LanguageSettingSchema } from "@pibot/protocol";
import { z } from "zod";

const appearance = {
  language: LanguageSettingSchema,
  theme: z.enum(["system", "light", "dark"]),
  botlerLogo: BotlerLogoSchema.optional(),
};
// Version 1 contained an obsolete chat preview. Strip it at the file boundary,
// before anything can pass through the preload or be rendered on startup.
export const StartupSnapshotSchema = z.union([
  z.strictObject({ version: z.literal(2), ...appearance }),
  z
    .object({ version: z.literal(1), ...appearance })
    .transform(({ version: _version, ...fields }) => ({
      version: 2 as const,
      ...fields,
    })),
]);
export type StartupSnapshot = z.infer<typeof StartupSnapshotSchema>;
export const STARTUP_SNAPSHOT_CHANNEL = "pibot:startup-snapshot";
