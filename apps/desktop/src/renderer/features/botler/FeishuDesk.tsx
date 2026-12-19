import {
  type FeishuDraft,
  type FeishuResult,
  FeishuScopes,
  type WorkAccess,
  type WorkPermission,
} from "@pibot/protocol";
import { useNavigation, useRpc, useSettings } from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { FeishuAgenda } from "./FeishuAgenda.tsx";
import { FeishuChats } from "./FeishuChats.tsx";
import { type Desk, Review } from "./FeishuShared.tsx";
import ui from "./feishu.module.css";
import styles from "./plan.module.css";

const permissions = Object.keys(FeishuScopes) as WorkPermission[];
type Access = Partial<
  Record<WorkPermission, { status: WorkAccess; account?: string; name?: string }>
>;
export function FeishuDesk({ locked }: { locked: boolean }) {
  const { peer } = useRpc();
  const { t } = useSettings();
  const { openSettings } = useNavigation();
  const [tab, setTab] = useState<"agenda" | "chats" | "permissions">("agenda");
  const [access, setAccess] = useState<Access>({});
  const recheck = useRef<() => void>(() => {});
  const [working, setWorking] = useState(false);
  const [notice, setNotice] =
    useState<
      Exclude<FeishuResult["status"], "agenda" | "targets" | "history" | "availability" | "review">
    >();
  const [review, setReview] = useState<Extract<FeishuResult, { status: "review" }>>();
  const [refresh, setRefresh] = useState(0);
  const request = useRef<AbortController | null>(null);
  const complete = useRef<(() => void) | undefined>(undefined);
  const connected = Object.values(access).find((g) => g?.account);
  const account = connected?.account ?? "";
  const connecting = Object.values(access).some((g) => g?.status === "connecting");
  useEffect(() => {
    if (!peer) return;
    const controller = new AbortController();
    const signal = controller.signal;
    let timer: ReturnType<typeof setTimeout>;
    let revision = 0;
    async function check() {
      if (!peer) return;
      const turn = ++revision;
      clearTimeout(timer);
      try {
        const states = await Promise.all(
          permissions.map(
            async (permission) =>
              [
                permission,
                await peer.call("botler.work.access", { permission, action: "status" }, { signal }),
              ] as const,
          ),
        );
        if (signal.aborted || turn !== revision) return;
        setAccess(Object.fromEntries(states));
        timer = setTimeout(check, states.some(([, g]) => g.status === "connecting") ? 2000 : 30000);
      } catch {
        if (!signal.aborted && turn === revision) {
          setAccess({});
          setNotice("failed");
        }
      }
    }
    recheck.current = () => void check();
    void check();
    const off = peer.on("botler.work.changed", () => void check());
    const offChannel = peer.on("channels.changed", () => void check());
    return () => {
      controller.abort();
      recheck.current = () => {};
      clearTimeout(timer);
      off();
      offChannel();
    };
  }, [peer]);
  useEffect(() => {
    if (locked || !account) setReview(undefined);
    return () => request.current?.abort();
  }, [locked, account]);
  const toggle = async (permission: WorkPermission, active: boolean) => {
    if (!peer || working) return;
    setWorking(true);
    setNotice(undefined);
    try {
      const grant = await peer.call("botler.work.access", {
        permission,
        action: active ? "disconnect" : "connect",
      });
      setAccess((previous) => ({ ...previous, [permission]: grant }));
      recheck.current();
    } catch {
      setNotice("failed");
    } finally {
      setWorking(false);
    }
  };
  const permission = (p: WorkPermission, detail = false) => {
    const state = access[p]?.status ?? "offline";
    const active = state === "connecting" || state === "connected";
    return (
      <div className={styles.stack} key={p}>
        <div className={styles.between}>
          <strong>{t(`botler.fs.perm.${p}`)}</strong>
          <Button
            variant="secondary"
            disabled={working || (!active && connecting)}
            onClick={() => void toggle(p, active)}
          >
            {t(active ? "botler.feishu.disconnect" : "botler.fs.authorize")}
          </Button>
        </div>
        <small>{t(`botler.feishu.scope.${p}`)}</small>
        {state !== "offline" && <small role="status">{t(`botler.feishu.state.${state}`)}</small>}
        {(detail || state === "denied" || state === "failed") && (
          <code className={ui.scope}>{FeishuScopes[p]}</code>
        )}
      </div>
    );
  };
  const run = useCallback(
    async (input: FeishuDraft | string, done?: () => void) => {
      if (!peer || locked || !account || request.current) return;
      const controller = new AbortController();
      request.current = controller;
      const options = { signal: controller.signal, timeoutMs: 60000 };
      const write = typeof input === "string";
      setWorking(true);
      setNotice(undefined);
      if (write) setReview(undefined);
      try {
        const result = write
          ? await peer.call(
              "botler.work.feishuConfirm",
              { account, ticket: input, confirmed: true },
              options,
            )
          : await peer.call("botler.work.feishuReview", { account, draft: input }, options);
        if (controller.signal.aborted) return;
        if (result.status === "review") {
          complete.current = done;
          setReview(result);
          return;
        }
        if (
          result.status === "agenda" ||
          result.status === "targets" ||
          result.status === "availability" ||
          result.status === "history"
        )
          return;
        setNotice(result.status);
        if (write && ["done", "partial", "unknown"].includes(result.status)) {
          complete.current?.();
          setRefresh((n) => n + 1);
        }
        recheck.current();
      } catch {
        if (!controller.signal.aborted) setNotice(write ? "unknown" : "failed");
      } finally {
        request.current = null;
        setWorking(false);
      }
    },
    [peer, locked, account],
  );
  const desk: Desk = {
    account,
    locked,
    working,
    permission,
    has: (p) => !!account && access[p]?.account === account,
    review: (d, done) => void run(d, done),
    refresh,
  };
  return (
    <section className={styles.page}>
      <header className={styles.between}>
        <div className={styles.stack}>
          <h2>{t("botler.fs.personal")}</h2>
          <small>
            {connected?.name || t("botler.fs.pairHint")} · {t("botler.fs.zone")}
          </small>
        </div>
        <Button
          variant="ghost"
          disabled={working}
          onClick={() => openSettings("remote", "messaging")}
        >
          {t("botler.fs.pair")}
        </Button>
      </header>
      <div className={ui.tabs}>
        {(["agenda", "chats", "permissions"] as const).map((k) => (
          <button
            key={k}
            type="button"
            disabled={working}
            aria-pressed={tab === k}
            onClick={() => {
              setTab(k);
              setNotice(undefined);
            }}
          >
            {t(`botler.fs.${k}`)}
          </button>
        ))}
      </div>
      {locked && <small>{t("botler.routine.readOnly")}</small>}
      {notice && (
        <div role="status" className={notice === "done" ? ui.success : styles.warning}>
          {t(`botler.fs.result.${notice}`)}
        </div>
      )}
      <div key={account}>
        {tab === "agenda" ? (
          desk.has("calendar") ? (
            <FeishuAgenda desk={desk} />
          ) : (
            <div className={styles.box}>{permission("calendar")}</div>
          )
        ) : tab === "chats" ? (
          <FeishuChats desk={desk} />
        ) : (
          <div className={styles.stack}>
            <p>{t("botler.fs.privacy")}</p>
            {permissions.map((p) => (
              <div className={styles.box} key={p}>
                {permission(p, true)}
              </div>
            ))}
          </div>
        )}
      </div>
      {review && !locked && (
        <Review
          data={review}
          name={connected?.name}
          cancel={() => setReview(undefined)}
          confirm={() => void run(review.ticket)}
        />
      )}
    </section>
  );
}
