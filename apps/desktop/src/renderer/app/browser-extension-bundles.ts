import type { BrowserExtensionStatusSchema } from "@pibot/protocol";
import type { z } from "zod";

type BrowserId = NonNullable<z.infer<typeof BrowserExtensionStatusSchema>["defaultBrowser"]>["id"];

export type ExtensionBundle = "chrome" | "firefox";
export const browserExtensionBundles: Partial<Record<BrowserId, ExtensionBundle>> = {
  chrome: "chrome",
  edge: "chrome",
  brave: "chrome",
  chromium: "chrome",
  ego: "chrome",
  firefox: "firefox",
};

export async function openExtensionBundle(bundle: ExtensionBundle) {
  if (!(await window.openBotlerExtension(bundle))) throw new Error("browser_extension_unavailable");
}
