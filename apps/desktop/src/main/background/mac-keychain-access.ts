import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { IndependentBackgroundState } from "@pibot/protocol";
import { z } from "zod";

const preference = z.strictObject({
  enabled: z.boolean(),
  confirmedBuild: z.string().min(1).max(100).optional(),
});
type State = NonNullable<IndependentBackgroundState["keychainState"]>;

// The owner must know the preference before the brain opens any stored credentials.
// Keep only the local preference here. macOS alone decides access to the encryption key.
export async function macKeychainAccess(dataDir: string, build: string, warn: () => void) {
  const file = join(dataDir, "keychain-preference.json");
  let state: State = "pending";
  try {
    const saved = preference.parse(JSON.parse(await readFile(file, "utf8")));
    state = !saved.enabled ? "off" : saved.confirmedBuild === build ? "ready" : "pending";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      state = "off";
      warn();
    }
  }
  let tail = Promise.resolve();
  function save(enabled: boolean, confirmed = false) {
    const data = JSON.stringify({ enabled, confirmedBuild: confirmed ? build : undefined });
    const next = tail.then(async () => {
      const tmp = file + "." + randomUUID();
      try {
        await writeFile(tmp, data, { mode: 0o600, flag: "wx" });
        await rename(tmp, file);
      } finally {
        await rm(tmp, { force: true });
      }
    });
    tail = next.catch(warn);
    return next;
  }
  return {
    state: () => state,
    permitted: () => state === "ready" || state === "checking",
    async set(enabled: boolean) {
      if (enabled && (state === "checking" || state === "ready")) return;
      await save(enabled);
      state = enabled ? "checking" : "off";
    },
    healthy() {
      if (state !== "checking") return;
      state = "ready";
      void save(true, true);
    },
    denied() {
      if (state !== "checking" && state !== "ready") return;
      state = "denied";
      void save(true);
    },
    flushed: () => tail,
  };
}
