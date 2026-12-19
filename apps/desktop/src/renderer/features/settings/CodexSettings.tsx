import { readMainBot } from "@pibot/client-core";
import { ChatGPTSignIn } from "@pibot/models/ui";
import {
  CHATGPT_CODEX_PROVIDER,
  isChatGPTPlanProvider,
  type ModelInfo,
  type Provider,
} from "@pibot/protocol";
import {
  normalizedThinking,
  SettingsLine,
  SettingsPage,
  SettingsRow,
  SettingsSection,
  TaskStatus,
  useRpc,
  useRpcEvent,
  useSettings,
  useTask,
} from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { LoginStartRow } from "../background/LoginStartRow.tsx";
import styles from "./dialog.module.css";

// Existing ChatGPT plan accounts use the same Codex backend with their own OAuth identity.
// Show one account and never migrate credentials or combine two users' model catalogs.
export function codexAccount(providers: Provider[], saved?: string) {
  const accounts = providers.filter((p) => isChatGPTPlanProvider(p.id) && p.chatgpt);
  const connected = accounts.filter((p) => p.chatgpt?.state === "connected");
  return (
    connected.find((p) => p.id === saved) ??
    connected[0] ??
    accounts.find((p) => p.id === CHATGPT_CODEX_PROVIDER && p.chatgpt?.available) ??
    accounts.find((p) => p.chatgpt?.available) ??
    accounts[0]
  );
}
export function codexModels(models: readonly ModelInfo[], provider = CHATGPT_CODEX_PROVIDER) {
  return models.filter(
    (m) => isChatGPTPlanProvider(provider) && m.provider === provider && m.input.includes("text"),
  );
}

export function CodexSettings() {
  const { peer } = useRpc();
  const { t, settings, update } = useSettings();
  const task = useTask();
  const [catalog, setCatalog] = useState<{
    provider: Provider;
    models: ModelInfo[];
    main?: string;
  }>();
  const [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    if (!peer) return;
    pending.current?.abort();
    const read = new AbortController();
    pending.current = read;
    const options = { signal: read.signal };
    try {
      const providers = await peer.call("providers.list", undefined, options);
      const provider = codexAccount(providers, settings?.defaultModel?.provider);
      if (!provider?.chatgpt) throw Error("codex_unavailable");
      const [models, bot] =
        provider.chatgpt.state === "connected"
          ? await Promise.all([
              peer.call("models.list", { availableOnly: true }, options),
              readMainBot(peer, read.signal),
            ])
          : ([[], undefined] as const);
      if (!read.signal.aborted) {
        setCatalog({
          provider,
          models: codexModels(models, provider.id),
          main: bot?.modelProvider === provider.id ? (bot.modelId ?? undefined) : undefined,
        });
        setFailed(false);
      }
    } catch {
      if (!read.signal.aborted) setFailed(true);
    }
  }, [peer, settings?.defaultModel?.provider]);
  useEffect(() => {
    void refresh();
    return () => pending.current?.abort();
  }, [refresh]);
  useRpcEvent("providers.changed", () => void refresh());
  useRpcEvent("providers.loginState", (event) => {
    if (isChatGPTPlanProvider(event.providerId) && event.state !== "connecting") void refresh();
  });
  const saved = settings?.defaultModel;
  const selected = catalog?.models.find(
    (m) => m.provider === saved?.provider && m.id === saved.id && m.id === catalog.main,
  );
  return (
    <SettingsPage>
      <TaskStatus task={task} />
      <LoginStartRow disabled={false} keychainOnly />
      {failed ? (
        <SettingsLine
          role="alert"
          tone="danger"
          action={
            <Button variant="secondary" onClick={() => void refresh()}>
              {t("botler.codex.retry")}
            </Button>
          }
        >
          {t("botler.codex.error")}
        </SettingsLine>
      ) : !catalog ? (
        <SettingsLine role="status">{t("common.loading")}</SettingsLine>
      ) : (
        <>
          <ChatGPTSignIn
            key={catalog.provider.id}
            provider={catalog.provider}
            refresh={refresh}
            lead={<p>{t("botler.codex.info")}</p>}
          />
          {catalog.provider.chatgpt?.state === "connected" && (
            <SettingsSection title={t("models.defaultModel")}>
              {!catalog.models.length ? (
                <SettingsLine role="status">{t("botler.codex.empty")}</SettingsLine>
              ) : (
                <SettingsRow
                  icon="bolt"
                  tone="blue"
                  label={t("botler.model")}
                  note={selected ? t("botler.codex.ready") : t("botler.codex.choose")}
                >
                  <select
                    className={styles.model}
                    aria-label={t("botler.codex.choose")}
                    value={selected?.id ?? ""}
                    disabled={task.busy}
                    onChange={(event) => {
                      const model = catalog.models.find((m) => m.id === event.currentTarget.value);
                      if (!model) return;
                      const preference = selected
                        ? (saved?.thinkingPreference ?? saved?.thinkingLevel)
                        : undefined;
                      void task.run(async () => {
                        await update({
                          defaultModel: {
                            provider: model.provider,
                            id: model.id,
                            thinkingLevel: normalizedThinking(model, preference),
                          },
                          auxiliaryModel: null,
                        });
                        await refresh();
                      });
                    }}
                  >
                    <option disabled value="">
                      {t("botler.codex.choose")}
                    </option>
                    {catalog.models.map((model) => (
                      <option key={model.id} value={model.id}>
                        {model.name || model.id}
                      </option>
                    ))}
                  </select>
                </SettingsRow>
              )}
            </SettingsSection>
          )}
        </>
      )}
    </SettingsPage>
  );
}
