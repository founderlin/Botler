// The grey line when the user's browser extension cannot do one step: too old, or disabled by
// the browser until the user accepts its new permission. The step itself goes on with computer use.
import type { ChatNotice } from "@pibot/protocol";
import { useRpc, useT } from "@pibot/renderer-kit";
import { useEffect, useState } from "react";
import {
  browserExtensionBundles,
  type ExtensionBundle,
  openExtensionBundle,
} from "../../../app/browser-extension-bundles.ts";
import styles from "../chat.module.css";

export function BrowserExtensionUpdateLine({
  notice,
}: {
  notice: Extract<ChatNotice, { kind: "browser_extension" }>;
}) {
  const t = useT();
  const { peer } = useRpc();
  const [bundle, setBundle] = useState<ExtensionBundle>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!peer) return;
    const lifetime = new AbortController();
    void peer
      .call("browserExtension.status", {}, { signal: lifetime.signal, timeoutMs: 5000 })
      .then((status) => {
        const id = status.defaultBrowser?.id;
        if (!lifetime.signal.aborted) setBundle(id ? browserExtensionBundles[id] : undefined);
      })
      .catch(() => {
        // Without a status the line still explains the step; only the link is missing.
      });
    return () => lifetime.abort();
  }, [peer]);
  const approval = notice.reason === "needs_approval";
  return (
    <p className={styles.systemLine} role="note" data-notice-id={notice.id}>
      {t(approval ? "browserExtension.update.needsApproval" : "browserExtension.update.required")}
      {bundle && (
        <>
          {" "}
          <button
            type="button"
            className={styles.sandboxLink}
            onClick={() => {
              setFailed(false);
              void openExtensionBundle(bundle).catch(() => setFailed(true));
            }}
          >
            {t(approval ? "browserExtension.update.openPage" : "browserExtension.update.how")}
          </button>
          {failed && <span role="alert">{t("workspace.failed")}</span>}
        </>
      )}
    </p>
  );
}
