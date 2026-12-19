import type {
  ChannelAccount,
  ChannelConversation,
  ChannelCredentials,
  ChannelFailure,
  ChannelPairing,
  ChannelPerson,
  ChannelTarget,
} from "@pibot/channels-contract";
import { ChannelFailureSchema } from "@pibot/channels-contract";
import { type Bot, type Group, isChatGPTPlanProvider } from "@pibot/protocol";
import { isKeychainError, useRpc, useRpcEvent } from "@pibot/renderer-kit";
import { useCallback, useEffect, useRef, useState } from "react";

export function parseChannelFailure(error: unknown): ChannelFailure {
  if (isKeychainError(error)) return "secrets_unavailable";
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const code = raw.startsWith("channel_") ? raw.slice("channel_".length) : raw;
  const parsed = ChannelFailureSchema.safeParse(code);
  return parsed.success ? parsed.data : "internal";
}

export interface ChannelsState {
  loading: boolean;
  busy: boolean;
  error?: string;
  keychainError: boolean;
  accounts: ChannelAccount[];
  pairings: ChannelPairing[];
  people: ChannelPerson[];
  conversations: ChannelConversation[];
  bots: Bot[];
  groups: Group[];
  reload(): Promise<void>;
  connect(credentials: ChannelCredentials): Promise<ChannelAccount>;
  setEnabled(id: string, enabled: boolean): Promise<void>;
  removeAccount(id: string): Promise<void>;
  resolvePairing(id: string, approve: boolean): Promise<void>;
  updatePerson(id: string, allowed: ChannelTarget[] | null): Promise<void>;
  removePerson(id: string): Promise<void>;
  updateConversation(
    id: string,
    patch: { target?: ChannelTarget | null; status?: "active" | "blocked"; directors?: string[] },
  ): Promise<void>;
}

export function useChannels(): ChannelsState {
  const { peer } = useRpc();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [keychainError, setKeychainError] = useState(false);
  const [accounts, setAccounts] = useState<ChannelAccount[]>([]);
  const [pairings, setPairings] = useState<ChannelPairing[]>([]);
  const [people, setPeople] = useState<ChannelPerson[]>([]);
  const [conversations, setConversations] = useState<ChannelConversation[]>([]);
  const [bots, setBots] = useState<Bot[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);

  const current = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    if (!peer) return;
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const options = { signal: controller.signal };
    try {
      const result = await peer.call("channels.list", {}, options);
      const accounts = result.accounts.filter((a) => a.platform === "feishu");
      const [details, botList, groupList] = await Promise.all([
        Promise.all(
          accounts.map(async ({ id: accountId }) => {
            const [people, pairings, conversations] = await Promise.all([
              peer.call("channels.people.list", { accountId, limit: 100 }, options),
              peer.call("channels.pairing.list", { accountId }, options),
              peer.call("channels.conversations.list", { accountId, limit: 100 }, options),
            ]);
            return { people, pairings, conversations };
          }),
        ),
        accounts.length ? peer.call("bots.list", { limit: 200 }, options) : [],
        accounts.length ? peer.call("groups.list", { limit: 200 }, options) : [],
      ]);
      if (controller.signal.aborted) return;
      setAccounts(accounts);
      setPairings(details.flatMap((row) => row.pairings.requests));
      setPeople(details.flatMap((row) => row.people.items));
      setConversations(details.flatMap((row) => row.conversations.items));
      const compatible = botList.filter(
        (b) =>
          !b.archivedAt &&
          b.kind !== "agent" &&
          isChatGPTPlanProvider(b.modelProvider ?? "") &&
          b.modelId,
      );
      const ids = new Set(compatible.map((b) => b.id));
      setBots(compatible);
      setGroups(groupList.filter((g) => g.members.every((m) => ids.has(m.botId))));
      setError(undefined);
      setKeychainError(false);
    } catch (err) {
      if (controller.signal.aborted) return;
      setKeychainError(isKeychainError(err));
      setError("load_failed");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [peer]);

  useEffect(() => {
    void load();
    return () => current.current?.abort();
  }, [load]);

  useRpcEvent("channels.changed", ({ platform }) => {
    if (!platform || platform === "feishu") void load();
  });

  const runAction = useCallback(async <T>(action: () => Promise<T>): Promise<T> => {
    setBusy(true);
    try {
      const result = await action();
      setError(undefined);
      setKeychainError(false);
      return result;
    } catch (err) {
      if (isKeychainError(err)) setKeychainError(true);
      throw err;
    } finally {
      setBusy(false);
    }
  }, []);

  const connect = useCallback(
    async (credentials: ChannelCredentials) => {
      if (!peer) throw new Error("channel_internal");
      return runAction(async () => {
        const account = await peer.call("channels.connect", {
          credentials,
          disclosureAccepted: true,
        });
        await load();
        return account;
      });
    },
    [peer, runAction, load],
  );

  const setEnabled = useCallback(
    async (id: string, enabled: boolean) => {
      if (!peer) return;
      await runAction(async () => {
        await peer.call("channels.setEnabled", { id, enabled });
        await load();
      });
    },
    [peer, runAction, load],
  );

  const removeAccount = useCallback(
    async (id: string) => {
      if (!peer) return;
      await runAction(async () => {
        await peer.call("channels.remove", { id });
        await load();
      });
    },
    [peer, runAction, load],
  );

  const resolvePairing = useCallback(
    async (id: string, approve: boolean) => {
      if (!peer) return;
      await runAction(async () => {
        await peer.call("channels.pairing.resolve", { id, approve });
        await load();
      });
    },
    [peer, runAction, load],
  );

  const updatePerson = useCallback(
    async (id: string, allowed: ChannelTarget[] | null) => {
      if (!peer) return;
      await runAction(async () => {
        await peer.call("channels.people.update", { id, allowed });
        await load();
      });
    },
    [peer, runAction, load],
  );

  const removePerson = useCallback(
    async (id: string) => {
      if (!peer) return;
      await runAction(async () => {
        await peer.call("channels.people.remove", { id });
        await load();
      });
    },
    [peer, runAction, load],
  );

  const updateConversation = useCallback(
    async (
      id: string,
      patch: { target?: ChannelTarget | null; status?: "active" | "blocked"; directors?: string[] },
    ) => {
      if (!peer) return;
      await runAction(async () => {
        await peer.call("channels.conversations.update", { id, ...patch });
        await load();
      });
    },
    [peer, runAction, load],
  );

  return {
    loading,
    busy,
    error,
    keychainError,
    accounts,
    pairings,
    people,
    conversations,
    bots,
    groups,
    reload: load,
    connect,
    setEnabled,
    removeAccount,
    resolvePairing,
    updatePerson,
    removePerson,
    updateConversation,
  };
}
