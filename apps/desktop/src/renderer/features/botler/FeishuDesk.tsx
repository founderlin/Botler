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
type AccessNotice = Exclude<
  FeishuResult["status"],
  "agenda" | "targets" | "history" | "availability" | "review"
>;
export function useFeishuAccess(): {
  peer: ReturnType<typeof useRpc>["peer"];
  t: ReturnType<typeof useSettings>["t"];
  working: boolean;
  setWorking: React.Dispatch<React.SetStateAction<boolean>>;
  notice: AccessNotice | undefined;
  setNotice: React.Dispatch<React.SetStateAction<AccessNotice | undefined>>;
  connected: Access[WorkPermission];
  account: string;
  access: Access;
  recheck: React.RefObject<() => void>;
  updateAccess: (selected: WorkPermission[], action: "connect" | "disconnect") => Promise<void>;
  permission: (p: WorkPermission) => React.JSX.Element;
} {
  const { openSettings } = useNavigation();
  const { peer } = useRpc();
  const { t } = useSettings();
  const [access, setAccess] = useState<Access>({});
  const recheck = useRef<() => void>(() => {});
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState<AccessNotice>();
  const connected = Object.values(access).find((g) => g?.account);
  const account = connected?.account ?? "";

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
        const states = await peer.call(
          "botler.work.feishuAccess",
          { permissions, action: "status" },
          { signal },
        );
        if (signal.aborted || turn !== revision) return;
        setNotice((previous) => (previous === "failed" ? undefined : previous));
        setAccess(
          Object.fromEntries(states.map(({ permission, ...grant }) => [permission, grant])),
        );
        timer = setTimeout(check, states.some((g) => g.status === "connecting") ? 2000 : 30000);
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
  const updateAccess = async (selected: WorkPermission[], action: "connect" | "disconnect") => {
    if (!peer || working || !selected.length) return;
    setWorking(true);
    setNotice(undefined);
    try {
      const grants = await peer.call("botler.work.feishuAccess", { permissions: selected, action });
      setAccess((previous) => ({
        ...previous,
        ...Object.fromEntries(grants.map(({ permission, ...g }) => [permission, g])),
      }));
      recheck.current();
    } catch {
      setNotice("failed");
    } finally {
      setWorking(false);
    }
  };
  const permission = (p: WorkPermission) => (
    <div className={styles.between}>
      <small>{t(`botler.feishu.scope.${p}`)}</small>
      <Button variant="secondary" onClick={() => openSettings("remote", "messaging")}>
        {t("botler.plugins.open")}
      </Button>
    </div>
  );
  return {
    peer,
    t,
    working,
    setWorking,
    notice,
    setNotice,
    connected,
    account,
    access,
    recheck,
    updateAccess,
    permission,
  };
}

export function FeishuDesk({ locked }: { locked: boolean }) {
  const { openSettings } = useNavigation();
  const [tab, setTab] = useState<"agenda" | "chats">("agenda");
  const {
    peer,
    t,
    working,
    setWorking,
    notice,
    setNotice,
    connected,
    account,
    access,
    recheck,
    permission,
  } = useFeishuAccess();
  const [review, setReview] = useState<Extract<FeishuResult, { status: "review" }>>();
  const [refresh, setRefresh] = useState(0);
  const request = useRef<AbortController | null>(null);
  const complete = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (locked || !account) setReview(undefined);
    return () => request.current?.abort();
  }, [locked, account]);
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
    [peer, locked, account, recheck, setWorking, setNotice],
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
          {t(connected ? "botler.fs.permissions" : "botler.fs.pair")}
        </Button>
      </header>
      <div className={ui.tabs}>
        {(["agenda", "chats"] as const).map((k) => (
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
        ) : (
          <FeishuChats desk={desk} />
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
