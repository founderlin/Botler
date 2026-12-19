import { readMainBot } from "@pibot/client-core";
import type { MethodResults, WorkList, WorkMaterial } from "@pibot/protocol";
import { useRpc, useSettings } from "@pibot/renderer-kit";
import { useEffect, useState } from "react";

export type Topic = MethodResults["topics.list"][number];
type Snapshot = {
  list: WorkList;
  projects: WorkMaterial[];
  meetings: WorkMaterial[];
  demo: boolean;
};
export function useWorkspace(demo: boolean, revision: number) {
  const { peer } = useRpc();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision requests a fresh snapshot after explicit user actions.
  useEffect(() => {
    if (!peer) return;
    const rpc = peer;
    let current: AbortController | undefined;
    const read = () => {
      current?.abort();
      current = new AbortController();
      const { signal } = current;
      async function materials(kind: WorkMaterial["kind"]) {
        const items: WorkMaterial[] = [];
        if (!demo) {
          let before: number | undefined;
          do {
            const page = await rpc.call("botler.work.materials", { kind, before }, { signal });
            items.push(...page.items);
            before = page.before;
          } while (before && !signal.aborted);
        }
        return items;
      }
      async function collect() {
        const list = await rpc.call("botler.work.list", { demo }, { signal });
        // Counts and project membership cover the whole workspace, not the first page.
        while (list.before && !signal.aborted) {
          const page = await rpc.call(
            "botler.work.list",
            { demo, before: list.before },
            { signal },
          );
          list.items.push(...page.items);
          list.before = page.before;
        }
        const [projects, meetings] = await Promise.all([
          materials("project"),
          materials("meeting"),
        ]);
        if (!signal.aborted) {
          setSnapshot({ demo, list, projects, meetings });
          setFailed(false);
        }
      }
      void collect().catch(() => {
        if (!signal.aborted) setFailed(true);
      });
    };
    read();
    const unsubscribe = peer.on("botler.work.changed", read);
    return () => {
      current?.abort();
      unsubscribe();
    };
  }, [peer, demo, revision]);
  return { snapshot: snapshot?.demo === demo ? snapshot : undefined, failed };
}

export function useTopics(demo: boolean, archived: boolean, query: string, revision: number) {
  const { peer } = useRpc();
  const [botId, setBot] = useState<string>();
  const [topics, setTopics] = useState<Topic[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision requests a fresh snapshot after explicit user actions.
  useEffect(() => {
    if (!peer || demo) return;
    const cancel = new AbortController();
    const { signal } = cancel;
    const timer = setTimeout(
      () => {
        void readMainBot(peer, signal)
          .then(async (bot) => {
            if (!bot || signal.aborted) return;
            setBot(bot.id);
            const result = await peer.call(
              "topics.list",
              {
                botId: bot.id,
                archived,
                query: query.trim() || undefined,
                withMessages: true,
                limit: 100,
              },
              { signal },
            );
            if (!signal.aborted)
              setTopics(result.filter((t) => t.kind === "dm" && !!t.archivedAt === archived));
          })
          .catch(() => {
            if (!signal.aborted) setTopics([]);
          });
      },
      query ? 180 : 0,
    );
    return () => {
      cancel.abort();
      clearTimeout(timer);
    };
  }, [peer, demo, archived, query, revision]);
  return { botId, topics: demo ? [] : topics };
}

export function Connections({ choose }: { choose?: boolean }) {
  const { peer } = useRpc();
  const { t, settings, update } = useSettings();
  const [models, setModels] = useState<MethodResults["models.list"]>();
  const [channel, setChannel] =
    useState<MethodResults["channels.list"]["accounts"][number]["status"]>();
  const [online, setOnline] = useState(navigator.onLine);
  const model = settings?.defaultModel;
  const [auth, setAuth] = useState<MethodResults["providers.authState"]>();
  useEffect(() => {
    if (!model?.provider || !peer) return;
    const cancel = new AbortController();
    void peer
      .call("providers.authState", { providerId: model.provider }, { signal: cancel.signal })
      .then(setAuth)
      .catch(() => {
        if (!cancel.signal.aborted) setAuth(undefined);
      });
    return () => cancel.abort();
  }, [model?.provider, peer]);
  useEffect(() => {
    if (!peer) return;
    const cancel = new AbortController();
    const { signal } = cancel;
    const refresh = () => setOnline(navigator.onLine);
    window.addEventListener("online", refresh, { signal });
    window.addEventListener("offline", refresh, { signal });
    void peer
      .call("models.list", { availableOnly: true }, { signal })
      .then(setModels)
      .catch(() => {
        if (!signal.aborted) setModels(undefined);
      });
    void peer
      .call("channels.list", {}, { signal })
      .then(({ accounts }) => {
        const feishu = accounts.filter((a) => a.platform === "feishu");
        setChannel(
          feishu.find((a) => a.status === "connected")?.status ?? feishu[0]?.status ?? "off",
        );
      })
      .catch(() => {
        if (!signal.aborted) setChannel(undefined);
      });
    return () => cancel.abort();
  }, [peer]);
  const active =
    models?.findIndex((m) => m.provider === model?.provider && m.id === model?.id) ?? -1;
  const status = !model
    ? "unconfigured"
    : auth?.providerId === model.provider &&
        (auth.state === "reauthRequired" || auth.error === "auth_failed")
      ? "missingAuth"
      : !online
        ? "offline"
        : !models
          ? "unknown"
          : active < 0
            ? "missingAuth"
            : "available";
  return (
    <>
      <span>
        {t(`botler.${status}`)} {model?.id}
      </span>
      {choose && !!models?.length && (
        <select
          aria-label={t("botler.pickModel")}
          value={active}
          onChange={(event) => {
            const next = models[Number(event.currentTarget.value)];
            if (next)
              void update({
                defaultModel: { id: next.id, provider: next.provider, thinkingLevel: "off" },
              });
          }}
        >
          <option disabled value={-1}>
            {t("botler.pickModel")}
          </option>
          {models.map((m, i) => (
            <option key={m.provider + m.id} value={i}>
              {m.provider} / {m.id}
            </option>
          ))}
        </select>
      )}
      {!choose && (
        <span>
          {t("botler.feishu")} · {t(`botler.${channel ?? "unknown"}`)}
        </span>
      )}
    </>
  );
}
