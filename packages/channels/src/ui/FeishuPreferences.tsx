import {
  type ChannelConversation,
  type ChannelPerson,
  ChannelPreferredName,
  FeishuJoinedAt,
} from "@pibot/channels-contract";
import { useRpc, useSettings } from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { useEffect, useRef, useState } from "react";
import styles from "./channels.module.css";

function useAction() {
  const flight = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => () => flight.current?.abort(), []);
  const run = async (fn: (signal: AbortSignal) => Promise<string>, failed: string) => {
    if (flight.current) return;
    const task = new AbortController();
    flight.current = task;
    setBusy(true);
    setMessage("");
    try {
      const result = await fn(task.signal);
      if (!task.signal.aborted) setMessage(result);
    } catch {
      if (!task.signal.aborted) setMessage(failed);
    } finally {
      if (!task.signal.aborted) setBusy(false);
      flight.current = null;
    }
  };
  return { busy, message, run, reset: () => setMessage("") };
}

export function PreferredName({ person }: { person: ChannelPerson }) {
  const { t } = useSettings();
  const { peer } = useRpc();
  const [name, setName] = useState(person.preferredName ?? "");
  const { busy, message, run, reset } = useAction();
  const save = () =>
    run(async (signal) => {
      if (!peer) return t("channels.people.saveError");
      const input = ChannelPreferredName.safeParse(name);
      if (!input.success) return t("channels.people.nameError");
      await peer.call(
        "channels.people.setPreferredName",
        { id: person.id, name: input.data },
        { signal, timeoutMs: 8000 },
      );
      return t("channels.people.saved");
    }, t("channels.people.saveError"));
  return (
    <div className={styles.timeField}>
      <div className={styles.rowControl}>
        <input
          className={styles.selectInput}
          aria-label={t("channels.people.name")}
          placeholder={t("channels.people.name")}
          maxLength={40}
          disabled={busy}
          value={name}
          onChange={(e) => {
            reset();
            setName(e.target.value);
          }}
        />
        <Button
          variant="secondary"
          disabled={busy || name === (person.preferredName ?? "")}
          onClick={() => void save()}
        >
          {t("channels.save")}
        </Button>
      </div>
      {message && <small role="status">{message}</small>}
    </div>
  );
}

export function HistoryCheck({ group }: { group: ChannelConversation }) {
  const { t } = useSettings();
  const { peer } = useRpc();
  const [time, setTime] = useState(group.feishuJoinedAt?.replace("T", " ") ?? "");
  const [stored, setStored] = useState(!!group.feishuJoinedAt);
  const { busy, message, run, reset } = useAction();
  const check = () =>
    run(async (signal) => {
      if (!peer) return t("channels.history.offline");
      const value = time.trim().replace(" ", "T");
      if (value && !FeishuJoinedAt.safeParse(value).success) return t("channels.history.invalid");
      const result = await peer.call(
        "channels.feishu.checkHistory",
        { id: group.id, joinedAt: value || null },
        { signal, timeoutMs: 20000 },
      );
      if (result.status === "cleared") setStored(false);
      if (result.status !== "ok") return t(`channels.history.${result.status}`);
      setStored(true);
      if (!result.count)
        return t(result.limited ? "channels.history.limitedEmpty" : "channels.history.empty");
      return (
        t("channels.history.result", {
          count: result.count,
          first: result.first,
          last: result.last,
        }) + (result.limited ? t("channels.history.limited") : "")
      );
    }, t("channels.history.failed"));
  return (
    <div className={styles.timeField}>
      <label className={styles.timeField}>
        <span>{t("channels.history.label")}</span>
        <input
          className={styles.selectInput}
          placeholder="YYYY-MM-DD HH:mm"
          disabled={busy}
          value={time}
          onChange={(e) => {
            reset();
            setTime(e.target.value);
          }}
        />
      </label>
      <span>{t("channels.history.hint")}</span>
      <Button
        variant="secondary"
        disabled={busy || (!time.trim() && !stored)}
        onClick={() => void check()}
      >
        {t(time.trim() ? "channels.history.check" : "channels.history.clear")}
      </Button>
      {message && <span role="status">{message}</span>}
    </div>
  );
}
