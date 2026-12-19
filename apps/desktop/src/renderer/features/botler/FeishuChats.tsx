import type { FeishuTarget } from "@pibot/protocol";
import { useSettings } from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { useState } from "react";
import { DateBar, type Desk, stamp, targetName, today, useRead } from "./FeishuShared.tsx";
import ui from "./feishu.module.css";
import styles from "./plan.module.css";

type Recipient = Exclude<FeishuTarget, { kind: "room" }>;
type Group = Extract<FeishuTarget, { kind: "group" }>;

export function Picker({
  desk,
  choose,
  inviting = false,
}: {
  desk: Desk;
  choose(t: FeishuTarget): void;
  inviting?: boolean;
}) {
  const { t } = useSettings();
  const [tab, setTab] = useState<"groups" | "contacts" | "rooms">("groups");
  const [group, setGroup] = useState<Group>();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const allowed = desk.has(tab);
  const { result, footer } = useRead(
    desk,
    !allowed
      ? undefined
      : tab === "groups"
        ? group
          ? { kind: "members", group: group.id }
          : { kind: "groups" }
        : query
          ? { kind: tab, query }
          : undefined,
  );
  const items =
    result?.status === "targets"
      ? result.items.filter(
          (i) =>
            tab !== "groups" ||
            i.name.toLocaleLowerCase().includes(text.trim().toLocaleLowerCase()),
        )
      : [];
  return (
    <div className={styles.stack}>
      <div className={ui.tabs}>
        {(["groups", "contacts", "rooms"] as const).map(
          (k) =>
            (inviting || k !== "rooms") && (
              <button
                key={k}
                type="button"
                aria-pressed={tab === k}
                onClick={() => {
                  setTab(k);
                  setText("");
                  setQuery("");
                  setGroup(undefined);
                }}
              >
                {t(`botler.fs.${k}`)}
              </button>
            ),
        )}
      </div>
      {!allowed ? (
        desk.permission(tab)
      ) : (
        <>
          {group && (
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                setGroup(undefined);
                setText("");
              }}
            >
              ‹ {group.name} · {t("botler.fs.members")}
            </button>
          )}
          <form
            className={ui.search}
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(text.trim());
            }}
          >
            <input
              type="search"
              maxLength={100}
              aria-label={t("botler.search")}
              placeholder={t(tab === "groups" ? "botler.fs.filter" : "botler.fs.search")}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setQuery("");
              }}
            />
            {tab !== "groups" && (
              <Button type="submit" variant="secondary" disabled={!text.trim()}>
                {t("botler.search")}
              </Button>
            )}
          </form>
          {tab === "contacts" && <small>{t("botler.fs.searchHint")}</small>}
          <div className={ui.list}>
            {items.map((i) => (
              <button
                type="button"
                key={i.id}
                onClick={() => {
                  if (inviting && i.kind === "group") {
                    setGroup(i);
                    setText("");
                  } else choose(i);
                }}
              >
                <span>{i.name || i.id}</span>
                <small>
                  {i.kind === "group" && i.external ? t("botler.fs.external") + " · " : ""}
                  {i.id.slice(-6)}
                </small>
              </button>
            ))}
            {result?.status === "targets" && !items.length && (
              <small>{t("botler.fs.noMatches")}</small>
            )}
          </div>
          {footer}
        </>
      )}
    </div>
  );
}

function History({ desk, to, select }: { desk: Desk; to: Group; select(r: Recipient): void }) {
  const { t } = useSettings();
  const [day, setDay] = useState(today);
  const [filter, setFilter] = useState("");
  const [showMembers, setShowMembers] = useState(false);
  const { result, footer, reload } = useRead(
    desk,
    desk.has("history") ? { kind: "history", group: to.id, day } : undefined,
  );
  const members = useRead(desk, desk.has("groups") ? { kind: "members", group: to.id } : undefined);
  const names = new Map(
    members.result?.status === "targets" ? members.result.items.map((p) => [p.id, p]) : [],
  );
  const list = result?.status === "history" ? result.messages : [];
  return (
    <div className={styles.stack}>
      <div className={styles.between}>
        <strong>{t("botler.fs.history")}</strong>
        <Button variant="ghost" onClick={() => setShowMembers(!showMembers)}>
          {t("botler.fs.members")}
        </Button>
      </div>
      {showMembers && (
        <>
          <div className={ui.list}>
            {Array.from(names.values()).map(
              (p) =>
                p.kind === "person" && (
                  <button key={p.id} type="button" onClick={() => select(p)}>
                    {targetName(p)}
                    <small>{t("botler.fs.direct")}</small>
                  </button>
                ),
            )}
          </div>
          {members.footer}
        </>
      )}
      {!desk.has("history") ? (
        desk.permission("history")
      ) : (
        <>
          <DateBar day={day} change={setDay} reload={reload} />
          <input
            type="search"
            placeholder={t("botler.fs.filter")}
            aria-label={t("botler.fs.filter")}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className={ui.history}>
            {list
              .filter((m) =>
                [m.text, names.get(m.sender)?.name ?? ""]
                  .join(" ")
                  .toLowerCase()
                  .includes(filter.toLowerCase()),
              )
              .map((m) => (
                <article key={m.id}>
                  <small>
                    {stamp(m.at).slice(11)} ·{" "}
                    {names.get(m.sender)?.name || m.sender.slice(-6) || t("botler.fs.noName")}
                  </small>
                  <p className={ui.body}>
                    {m.deleted ? t("botler.fs.deleted") : m.text || "[" + m.kind + "]"}
                  </p>
                </article>
              ))}
            {result?.status === "history" && !list.length && <small>{t("botler.fs.quiet")}</small>}
          </div>
          {footer}
        </>
      )}
    </div>
  );
}

function Conversation({
  desk,
  to,
  select,
}: {
  desk: Desk;
  to: Recipient;
  select(r: Recipient): void;
}) {
  const { t } = useSettings();
  const [message, setMessage] = useState("");
  const [copy, setCopy] = useState<"copied" | "copyFail">();
  return (
    <div className={styles.stack}>
      <div>
        <small>
          {t(to.kind === "group" ? "botler.fs.group" : "botler.fs.direct")} ·{" "}
          {t("botler.fs.asUser")}
        </small>
        <h3>{targetName(to)}</h3>
      </div>
      {to.kind === "group" && to.external && <small>{t("botler.fs.externalHint")}</small>}
      {!desk.locked && (
        <>
          <textarea
            rows={4}
            maxLength={3000}
            aria-label={t("botler.fs.compose")}
            placeholder={t("botler.fs.compose")}
            value={message}
            disabled={desk.working}
            onChange={(e) => {
              setMessage(e.target.value);
              setCopy(undefined);
            }}
          />
          <div className={styles.between}>
            <Button
              variant="ghost"
              disabled={!message.trim()}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(message.trim());
                  setCopy("copied");
                } catch {
                  setCopy("copyFail");
                }
              }}
            >
              {t(copy ? `botler.fs.${copy}` : "botler.fs.copy")}
            </Button>
            {desk.has("send") && (
              <Button
                disabled={desk.working || !message.trim()}
                onClick={() =>
                  desk.review({ kind: "send", to, text: message.trim() }, () => setMessage(""))
                }
              >
                {t("botler.fs.reviewSend")}
              </Button>
            )}
          </div>
          {!desk.has("send") && desk.permission("send")}
        </>
      )}
      {to.kind === "group" && <History desk={desk} to={to} select={select} />}
    </div>
  );
}
export function FeishuChats({ desk }: { desk: Desk }) {
  const { t } = useSettings();
  const [to, setTo] = useState<Recipient>();
  function choose(target: FeishuTarget) {
    if (target.kind !== "room" && !desk.working) setTo(target);
  }
  const selected =
    to && (to.kind === "group" ? desk.has("groups") : desk.has("contacts") || desk.has("groups"))
      ? to
      : undefined;
  return (
    <div className={styles.columns}>
      <div className={styles.box}>
        <Picker desk={desk} choose={choose} />
      </div>
      <div className={styles.box}>
        {selected ? (
          <Conversation key={selected.id} desk={desk} to={selected} select={choose} />
        ) : (
          <p>{t("botler.fs.pick")}</p>
        )}
      </div>
    </div>
  );
}
