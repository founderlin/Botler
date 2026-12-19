import type { FeishuEvent, FeishuTarget } from "@pibot/protocol";
import { useSettings } from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { useState } from "react";
import { time } from "./Availability.tsx";
import { Picker } from "./FeishuChats.tsx";
import { DateBar, type Desk, local, stamp, targetName, today, useRead } from "./FeishuShared.tsx";
import ui from "./feishu.module.css";
import styles from "./plan.module.css";

type Guest = Exclude<FeishuTarget, { kind: "group" }>;
const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
function Busy({
  desk,
  target,
  day,
  start,
  end,
}: {
  desk: Desk;
  target: string;
  day: string;
  start: number;
  end: number;
}) {
  const { t } = useSettings();
  const { result, footer } = useRead(desk, { kind: "availability", target, day, start, end });
  return result?.status === "availability" ? (
    <small className={result.busy ? styles.warning : undefined}>
      {t(result.busy ? "botler.fs.busy" : "botler.fs.free")}
    </small>
  ) : (
    footer
  );
}

function Editor({
  desk,
  original,
  initial,
  close,
}: {
  desk: Desk;
  original?: FeishuEvent;
  initial: string;
  close(day?: string): void;
}) {
  const { t } = useSettings();
  const [title, setTitle] = useState(original?.title ?? "");
  const [day, setDay] = useState(original ? local(original.start).slice(0, 10) : initial);
  const from =
    initial === today()
      ? Math.min(1379, Math.ceil((minutes(local(Date.now()).slice(11, 16)) + 1) / 30) * 30)
      : 600;
  const [a, setA] = useState(original ? local(original.start).slice(11, 16) : time(from));
  const [b, setB] = useState(original ? local(original.end).slice(11, 16) : time(from + 60));
  const [guests, setGuests] = useState<Guest[]>([]);
  const [video, setVideo] = useState(false);
  const [picker, setPicker] = useState(false);
  const [checking, setChecking] = useState(false);
  const start = minutes(a),
    end = minutes(b);
  const valid =
    day.length === 10 &&
    !!a &&
    !!b &&
    start < end &&
    Date.parse(day + "T" + a + ":00+08:00") > Date.now();
  const ready =
    valid &&
    !!title.trim() &&
    title.trim() !== "Botler" &&
    (!video || guests.some((g) => g.kind === "person"));
  const fields = { day, start, end, title: title.trim() };
  function choose(target: FeishuTarget) {
    if (target.kind === "group") return;
    setGuests((prev) => [
      ...prev.filter((g) => g.id !== target.id && (target.kind !== "room" || g.kind !== "room")),
      target,
    ]);
    setPicker(false);
  }
  return (
    <div className={styles.box}>
      <div className={styles.between}>
        <h3>{t(original ? "botler.fs.edit" : "botler.fs.create")}</h3>
        <Button variant="ghost" disabled={desk.working} onClick={() => close()}>
          {t("common.cancel")}
        </Button>
      </div>
      <div className={styles.stack}>
        <label>
          {t("botler.fs.title")}
          <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className={styles.meta}>
          <label>
            {t("botler.fs.date")}
            <input
              type="date"
              value={day}
              onChange={(e) => {
                setDay(e.target.value);
                setChecking(false);
              }}
            />
          </label>
          <label>
            {t("botler.fs.from")}
            <input
              type="time"
              value={a}
              onChange={(e) => {
                setA(e.target.value);
                setChecking(false);
              }}
            />
          </label>
          <label>
            {t("botler.fs.to")}
            <input
              type="time"
              value={b}
              onChange={(e) => {
                setB(e.target.value);
                setChecking(false);
              }}
            />
          </label>
        </div>
        {!valid && <small>{t("botler.fs.timeHint")}</small>}
        {title.trim() === "Botler" && <small>{t("botler.fs.reserved")}</small>}
        {!original && (
          <>
            <div className={styles.meta}>
              <input
                type="checkbox"
                id="fs-video"
                checked={video}
                onChange={(e) => setVideo(e.target.checked)}
              />
              <label htmlFor="fs-video">{t("botler.fs.video")}</label>
            </div>
            {video && !guests.some((g) => g.kind === "person") && (
              <small>{t("botler.fs.videoGuest")}</small>
            )}
            {guests.map((g) => (
              <div className={styles.between} key={g.id}>
                <span>{targetName(g)}</span>
                {checking && valid && desk.has("availability") && (
                  <Busy desk={desk} target={g.id} day={day} start={start} end={end} />
                )}
                <Button
                  variant="ghost"
                  onClick={() => setGuests(guests.filter((x) => x.id !== g.id))}
                >
                  {t("botler.fs.remove")}
                </Button>
              </div>
            ))}
            <div className={styles.meta}>
              <Button
                variant="secondary"
                disabled={guests.length >= 30}
                onClick={() => setPicker(!picker)}
              >
                {t(picker ? "botler.fs.hide" : "botler.fs.add")}
              </Button>
              {guests.length > 0 && (
                <Button variant="ghost" disabled={!valid} onClick={() => setChecking(!checking)}>
                  {t("botler.fs.check")}
                </Button>
              )}
            </div>
            {checking &&
              guests.length > 0 &&
              !desk.has("availability") &&
              desk.permission("availability")}
            {picker && <Picker desk={desk} choose={choose} inviting />}
          </>
        )}
      </div>
      <Button
        disabled={!ready || desk.working}
        onClick={() =>
          desk.review(
            original
              ? { kind: "edit", original, ...fields }
              : { kind: "create", ...fields, guests, video },
            () => close(day),
          )
        }
      >
        {t("botler.fs.review")}
      </Button>
    </div>
  );
}

export function FeishuAgenda({ desk }: { desk: Desk }) {
  const { t } = useSettings();
  const [day, setDay] = useState(today);
  const [editing, setEditing] = useState<FeishuEvent | "new">();
  const [cancel, setCancel] = useState<string>();
  const { result, reload, footer } = useRead(desk, { kind: "agenda", day });
  const close = (next?: string) => {
    setEditing(undefined);
    if (next) setDay(next);
  };
  return (
    <div className={styles.stack}>
      <div className={styles.between}>
        <DateBar
          day={day}
          change={(d) => {
            setDay(d);
            setCancel(undefined);
          }}
          reload={reload}
        />
        {!desk.locked && !editing && (
          <Button disabled={desk.working} onClick={() => setEditing("new")}>
            {t("botler.fs.create")}
          </Button>
        )}
      </div>
      <div className={editing && !desk.locked ? styles.columns : styles.stack}>
        {editing && !desk.locked && (
          <Editor
            desk={desk}
            initial={day}
            original={editing === "new" ? undefined : editing}
            close={close}
          />
        )}
        <div className={styles.box}>
          <h3>{t("botler.fs.primary")}</h3>
          {footer}
          {result?.status === "agenda" &&
            (!result.events.length ? (
              <small>{t("botler.fs.empty")}</small>
            ) : (
              result.events.map((e) => {
                const sameDay =
                  local(e.end).slice(0, 10) === day && local(e.start).slice(0, 10) === day;
                return (
                  <article key={e.id} className={ui.entry}>
                    <div className={styles.stack}>
                      <small>
                        {e.allDay
                          ? t("botler.fs.allDay")
                          : sameDay
                            ? stamp(e.start).slice(-5) + " – " + stamp(e.end).slice(-5)
                            : stamp(e.start) + " – " + stamp(e.end)}{" "}
                        · {t(e.free ? "botler.fs.free" : "botler.fs.busy")}
                      </small>
                      <strong>{e.title || t("botler.fs.noName")}</strong>
                      {e.location && <small>{e.location}</small>}
                      {e.meeting && (
                        <input
                          readOnly
                          aria-label={t("botler.fs.video")}
                          value={e.meeting}
                          onFocus={(ev) => ev.target.select()}
                        />
                      )}
                    </div>
                    {!desk.locked && e.own && !editing && e.end > Date.now() && (
                      <>
                        <div className={styles.meta}>
                          {sameDay && (
                            <Button
                              variant="ghost"
                              disabled={desk.working}
                              onClick={() => setEditing(e)}
                            >
                              {t("botler.fs.edit")}
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            disabled={desk.working}
                            onClick={() =>
                              desk.has("cancel")
                                ? desk.review({ kind: "cancel", original: e }, () =>
                                    setCancel(undefined),
                                  )
                                : setCancel(e.id)
                            }
                          >
                            {t("botler.fs.cancel")}
                          </Button>
                        </div>
                        {cancel === e.id && !desk.has("cancel") && desk.permission("cancel")}
                      </>
                    )}
                  </article>
                );
              })
            ))}
          <small>{t("botler.fs.editHint")}</small>
        </div>
      </div>
    </div>
  );
}
