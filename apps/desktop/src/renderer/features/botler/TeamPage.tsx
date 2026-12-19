import type { TeamConfig, TeamView } from "@pibot/botler-contract";
import type { Provider } from "@pibot/protocol";
import { useNavigation, useRpc, useRpcEvent, useSettings } from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./team.module.css";

export function TeamPage({ locked }: { locked: boolean }) {
  const { peer } = useRpc();
  const { t } = useSettings();
  const { openSettings } = useNavigation();
  const [page, setPage] = useState(0);
  const [view, setView] = useState<TeamView>();
  const [edit, setEdit] = useState<TeamConfig>();
  const [plan, setPlan] = useState<Provider["chatgpt"]>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"saved" | "error">();
  const read = useRef<AbortController | null>(null);
  const saving = useRef(false);
  const reload = useCallback(
    async (save?: TeamConfig) => {
      if (!peer || saving.current) return;
      read.current?.abort();
      const job = new AbortController();
      read.current = job;
      const options = { signal: job.signal };
      saving.current = !!save;
      setBusy(true);
      try {
        const [data, providers] = await Promise.all([
          peer.call(
            "botler.work.team",
            { page: save ? 0 : page, ...(save ? { save } : {}) },
            options,
          ),
          peer.call("providers.list", undefined, options),
        ]);
        if (job.signal.aborted) return;
        setView(data);
        setPlan(providers.find((p) => p.id === data.model.split(" / ")[0])?.chatgpt);
        if (save) {
          setEdit(undefined);
          setPage(0);
          setNotice("saved");
        } else setNotice((old) => (old === "error" ? undefined : old));
      } catch {
        if (!job.signal.aborted) setNotice("error");
      } finally {
        if (read.current === job) {
          saving.current = false;
          if (!job.signal.aborted) setBusy(false);
        }
      }
    },
    [page, peer],
  );
  useEffect(() => {
    void reload();
    return () => read.current?.abort();
  }, [reload]);
  useRpcEvent("botler.work.changed", () => void reload());
  useRpcEvent("providers.changed", () => void reload());
  useRpcEvent("channels.changed", () => void reload());
  const form = edit ?? view?.config;
  const change = (patch: Partial<TeamConfig>) => {
    if (form) setEdit({ ...form, ...patch });
    setNotice(undefined);
  };
  const state = plan?.usageLimited
    ? t("botler.pilot.quota")
    : plan?.state === "connected"
      ? (plan.account ?? "ChatGPT")
      : t("botler.pilot.login");
  return (
    <div className={styles.team}>
      <div className={styles.row}>
        <h2>{t("botler.pilot.status")}</h2>
        <Button variant="secondary" disabled={busy} onClick={() => void reload()}>
          {t("botler.pilot.refresh")}
        </Button>
      </div>
      {notice && <p role="status">{t(`botler.pilot.${notice}`)}</p>}
      {!view && busy && <p>{t("common.loading")}</p>}
      {view && form && (
        <>
          <section>
            <div className={styles.row}>
              <div>
                <strong>{state}</strong>
                <p>
                  {view.model} ·{" "}
                  {t("botler.pilot.usage", { used: view.used, daily: view.config.daily })}
                </p>
              </div>
              <Button variant="secondary" onClick={() => openSettings("models")}>
                {t("botler.pilot.account")}
              </Button>
            </div>
            <div className={styles.row}>
              <h3>{t("botler.pilot.group")}</h3>
              <Button variant="secondary" onClick={() => openSettings("remote", "messaging")}>
                {t("botler.plugins.open")}
              </Button>
            </div>
            <p>{t("botler.pilot.scope")}</p>
            <p>{t("botler.pilot.instructions")}</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!locked && edit) void reload(edit);
              }}
            >
              <label>
                {t("botler.pilot.group")}
                <select
                  disabled={locked || busy}
                  value={form.group ?? ""}
                  onChange={(e) => change({ group: e.target.value || null })}
                >
                  <option value="">{t("botler.pilot.off")}</option>
                  {form.group && !view.groups.some((g) => g.id === form.group) && (
                    <option disabled value={form.group}>
                      {t("botler.pilot.invalid")}
                    </option>
                  )}
                  {view.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </label>
              {(["messages", "daily"] as const).map((k) => (
                <label key={k}>
                  {t(`botler.pilot.${k}`)}
                  <input
                    type="number"
                    required
                    min={1}
                    max={100}
                    value={form[k] || ""}
                    disabled={locked || busy}
                    onChange={(e) => change({ [k]: Number(e.target.value) })}
                  />
                </label>
              ))}
              <p>{t("botler.pilot.consent")}</p>
              <Button type="submit" disabled={!edit || locked || busy}>
                {t("botler.pilot.save")}
              </Button>
            </form>
          </section>
          {(["tasks", "decisions"] as const).map((key) => (
            <section key={key}>
              <h3>{t(key === "tasks" ? "botler.pilot.tasks" : "botler.pilot.memory")}</h3>
              {!view[key].length && <p>{t("botler.pilot.none")}</p>}
              {view[key].map((line) => (
                <article key={line}>{line}</article>
              ))}
            </section>
          ))}
          {(page > 0 || view.more) && (
            <div className={styles.row}>
              <Button
                variant="secondary"
                disabled={busy || page === 0}
                onClick={() => setPage(page - 1)}
              >
                {t("botler.pilot.prev")}
              </Button>
              <span>{page + 1}</span>
              <Button
                variant="secondary"
                disabled={busy || !view.more}
                onClick={() => setPage(page + 1)}
              >
                {t("botler.pilot.next")}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
