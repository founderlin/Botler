import type {
  FeishuDraft,
  FeishuQuery,
  FeishuResult,
  FeishuTarget,
  WorkPermission,
} from "@pibot/protocol";
import { useRpc, useSettings } from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { span } from "./Availability.tsx";
import ui from "./feishu.module.css";
import styles from "./plan.module.css";

export type Desk = {
  account: string;
  locked: boolean;
  working: boolean;
  refresh: number;
  has(p: WorkPermission): boolean;
  permission(p: WorkPermission): ReactNode;
  review(d: FeishuDraft, done: () => void): void;
};
export const local = (ms: number) => new Date(ms + 28800000).toISOString();
export const today = () => local(Date.now()).slice(0, 10);
export const stamp = (ms: number) => local(ms).slice(0, 16).replace("T", " ");
export const targetName = (t: FeishuTarget) =>
  (t.name || t.id) + (t.name ? " · " + t.id.slice(-6) : "");

export function DateBar({
  day,
  change,
  reload,
}: {
  day: string;
  change(d: string): void;
  reload(): void;
}) {
  const { t } = useSettings();
  const move = (n: number) =>
    change(new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10));
  return (
    <div className={styles.meta}>
      <button
        type="button"
        className={styles.icon}
        aria-label={t("botler.fs.prev")}
        onClick={() => move(-1)}
      >
        ‹
      </button>
      <input
        type="date"
        aria-label={t("botler.fs.date")}
        value={day}
        onChange={(e) => {
          if (e.target.value.length === 10) change(e.target.value);
        }}
      />
      <button
        type="button"
        className={styles.icon}
        aria-label={t("botler.fs.next")}
        onClick={() => move(1)}
      >
        ›
      </button>
      <Button variant="ghost" onClick={() => change(today())}>
        {t("botler.agenda.today")}
      </Button>
      <Button variant="ghost" onClick={reload}>
        {t("botler.agenda.refresh")}
      </Button>
    </div>
  );
}

export function useRead({ account, refresh }: Desk, query: FeishuQuery | undefined) {
  const { peer } = useRpc();
  const { t } = useSettings();
  const [version, bump] = useState(0);
  const [page, setPage] = useState<{ key: string; cursor: string }>();
  const [state, setState] = useState<{ key: string; data: FeishuResult; cursor?: string }>();
  const key = JSON.stringify([account, query, version, refresh]);
  const cursor = page?.key === key ? page.cursor : undefined;
  const result = state?.key === key ? state.data : undefined;
  const current = useEffectEvent(() => query);
  useEffect(() => {
    const request = current();
    if (!peer || !request || !account || !key) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const q =
      cursor && request.kind !== "agenda" && request.kind !== "availability"
        ? { ...request, cursor }
        : request;
    void peer
      .call("botler.work.feishuRead", { account, query: q }, { signal, timeoutMs: 30000 })
      .then((data) => {
        if (signal.aborted) return;
        setState((prev) => {
          const old = prev?.key === key && cursor ? prev.data : undefined;
          if (data.status === "targets" && old?.status === "targets")
            return {
              key,
              cursor,
              data: {
                ...data,
                items: [...new Map([...old.items, ...data.items].map((i) => [i.id, i])).values()],
              },
            };
          if (data.status === "history" && old?.status === "history")
            return {
              key,
              cursor,
              data: {
                ...data,
                messages: [
                  ...new Map([...old.messages, ...data.messages].map((i) => [i.id, i])).values(),
                ],
              },
            };
          return { key, cursor, data };
        });
      })
      .catch(() => {
        if (!signal.aborted) setState({ key, cursor, data: { status: "failed" } });
      });
    return () => controller.abort();
  }, [peer, account, key, cursor]);
  const loading = !!query && (!result || state?.cursor !== cursor);
  const reload = () => bump((n) => n + 1);
  const next = result && "cursor" in result ? result.cursor : undefined;
  const footer = loading ? (
    <small role="status">{t("botler.fs.loading")}</small>
  ) : next && next !== cursor ? (
    <Button variant="ghost" onClick={() => setPage({ key, cursor: next })}>
      {t("botler.fs.more")}
    </Button>
  ) : result &&
    (result.status === "expired" ||
      result.status === "denied" ||
      result.status === "failed" ||
      result.status === "offline") ? (
    <p role="alert" className={styles.warning}>
      {t(`botler.fs.result.${result.status}`)}{" "}
      <button type="button" className={styles.link} onClick={reload}>
        {t("botler.agenda.refresh")}
      </button>
    </p>
  ) : null;
  return { result, footer, reload };
}

export function Review({
  data,
  name,
  cancel,
  confirm,
}: {
  data: Extract<FeishuResult, { status: "review" }>;
  name?: string;
  cancel(): void;
  confirm(): void;
}) {
  const { t } = useSettings();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const d = data.draft;
  const action = t(`botler.fs.confirm.${d.kind}`);
  return (
    <dialog className={styles.dialog} ref={ref} onCancel={cancel} aria-labelledby="feishu-approve">
      <div className={styles.stack}>
        <h3 id="feishu-approve">{action}</h3>
        <small>
          {t("botler.fs.asUser")} · {name || t("botler.fs.personal")}
        </small>
        {d.kind === "send" ? (
          <>
            <strong>
              {t(d.to.kind === "person" ? "botler.fs.direct" : "botler.fs.group")} ·{" "}
              {targetName(d.to)}
            </strong>
            {d.to.kind === "group" && d.to.external && <small>{t("botler.fs.external")}</small>}
            <p className={ui.body}>{d.text}</p>
          </>
        ) : (
          <>
            {"original" in d && (
              <p>
                {d.original.title} · {stamp(d.original.start)} – {stamp(d.original.end)}
              </p>
            )}
            {d.kind !== "cancel" && (
              <strong>
                {d.title} · {d.day} {span(d)} · {t("botler.fs.zone")}
              </strong>
            )}
            {d.kind === "create" && (
              <>
                <p>{t(d.video ? "botler.fs.video" : "botler.fs.event")}</p>
                {d.guests.map((g) => (
                  <p key={g.id}>{targetName(g)}</p>
                ))}
              </>
            )}
            {(d.kind !== "create" || d.guests.length > 0) && <small>{t("botler.fs.notify")}</small>}
            {data.conflict && <p className={styles.warning}>{t("botler.fs.conflict")}</p>}
          </>
        )}
        <div className={styles.meta}>
          <Button variant="secondary" onClick={cancel}>
            {t("common.cancel")}
          </Button>
          <Button onClick={confirm}>{action}</Button>
        </div>
      </div>
    </dialog>
  );
}
