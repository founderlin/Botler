import type { PlanDay, PlanEntry, PlanResult, WorkItem, WorkWindow } from "@pibot/protocol";
import { useRpc, useSettings } from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Availability, span, time } from "./Availability.tsx";
import { FeishuConnect } from "./FeishuConnect.tsx";
import { formatWorkTime } from "./fields.tsx";
import styles from "./plan.module.css";
import shared from "./workbench.module.css";

const sample = "2026-12-17";
const shift = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
const customer = { start: 960, end: 1005, busy: true };
const isMeeting = (w: WorkWindow) => w.busy && w.start === customer.start && w.end === customer.end;
type Approval = { plan: PlanDay; entry: PlanEntry; title: string; cancel: boolean };

function Review({
  request,
  close,
  approve,
  working,
}: {
  request: Approval;
  close: () => void;
  approve: () => void;
  working: boolean;
}) {
  const { t } = useSettings();
  const { entry, plan, cancel, title } = request;
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const live = !cancel && plan.calendar;
  const label = t(
    cancel
      ? "botler.agenda.drop"
      : live && entry.block?.mode === "manual"
        ? "botler.agenda.publish"
        : entry.block
          ? "botler.agenda.change"
          : "botler.agenda.confirm",
  );
  return (
    <dialog
      className={styles.dialog}
      ref={ref}
      aria-labelledby="plan-review"
      onCancel={(e) => {
        e.preventDefault();
        if (!working) close();
      }}
    >
      <div className={styles.stack}>
        <small>
          {t(live ? "botler.agenda.live" : "botler.agenda.manual")} · {t("botler.shanghai")}
        </small>
        <h3 id="plan-review">{title}</h3>
        {entry.block && (cancel || entry.reason !== "transfer") && (
          <p>
            {t("botler.agenda.original")} · {entry.block.day} <b>{span(entry.block)}</b>
          </p>
        )}
        {!cancel && entry.proposed && (
          <p>
            {t("botler.agenda.next")} · {plan.day} <b>{span(entry.proposed)}</b> ·{" "}
            {t("botler.agenda.duration", { n: entry.minutes })}
          </p>
        )}
        <p className={shared.note}>{t(live ? "botler.agenda.warning" : "botler.agenda.hint")}</p>
        <div className={shared.actions}>
          <Button variant="ghost" disabled={working} onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button disabled={working} onClick={approve}>
            {label}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

function Timeline({ plan, items }: { plan: PlanDay; items: Map<string, WorkItem> }) {
  const { t } = useSettings();
  const ranges = plan.windows.filter((w) => !w.busy);
  const slots = plan.entries.flatMap((e) =>
    [
      e.block?.day === plan.day ? { ...e.block, label: t("botler.agenda.hold") } : null,
      e.pending?.day === plan.day ? { ...e.pending, label: t("botler.agenda.await") } : null,
      e.proposed ? { ...e.proposed, label: t("botler.agenda.proposal") } : null,
    ].flatMap((x) => (x ? [{ ...x, title: items.get(e.id)?.title }] : [])),
  );
  const cuts = Array.from(
    new Set([...ranges, ...slots, ...plan.busy].flatMap((r) => [r.start, r.end])),
  ).sort((a, b) => a - b);
  const sections = cuts.flatMap((start, i) => {
    const end = cuts[i + 1];
    if (!end) return [];
    const within = (r: { start: number; end: number }) => r.start <= start && end <= r.end;
    const block = slots.find(within);
    const busy = plan.busy.some(within);
    if (!busy && !block && !ranges.some(within)) return [];
    return [{ start, end, block, busy }];
  });
  return (
    <div className={styles.timeline}>
      {sections.map(({ start, end, busy, block }) => (
        <div
          className={styles.slot}
          key={start}
          data-kind={busy && block ? "conflict" : busy ? "busy" : block ? "block" : "free"}
        >
          <time>{span({ start, end })}</time>
          <div>
            {block ? (
              <>
                <strong>{block.title}</strong>
                <small>
                  {block.label}
                  {busy && " · " + t("botler.agenda.reason.conflict")}
                </small>
              </>
            ) : (
              t(busy ? "botler.agenda.busy" : "botler.agenda.free")
            )}
          </div>
        </div>
      ))}
      {!ranges.length && <p className={shared.note}>{t("botler.agenda.empty")}</p>}
    </div>
  );
}

function Estimate({
  entry,
  save,
  working,
}: {
  entry: PlanEntry;
  save: (minutes: number) => void;
  working: boolean;
}) {
  const { t } = useSettings();
  const [editing, setEditing] = useState(false);
  const [minutes, setMinutes] = useState(String(entry.minutes));
  if (!editing)
    return (
      <button
        type="button"
        className={styles.link}
        title={t("botler.agenda.set")}
        onClick={() => setEditing(true)}
      >
        {t("botler.agenda.duration", { n: entry.minutes })}
      </button>
    );
  return (
    <form
      className={shared.actions}
      onSubmit={(e) => {
        e.preventDefault();
        save(Number(minutes));
        setEditing(false);
      }}
    >
      <input
        type="number"
        min={1}
        max={720}
        required
        aria-label={t("botler.agenda.minutes")}
        value={minutes}
        onChange={(e) => setMinutes(e.target.value)}
      />
      <Button type="submit" variant="secondary" disabled={working}>
        {t("botler.agenda.update")}
      </Button>
      <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
        {t("common.cancel")}
      </Button>
    </form>
  );
}

export function PlanPage({
  demo,
  locked,
  items,
  expanded,
  toggle,
  detail,
}: {
  demo: boolean;
  locked: boolean;
  items: WorkItem[];
  expanded?: string;
  toggle: (id: string) => void;
  detail: (id: string) => ReactNode;
}) {
  const { peer } = useRpc();
  const { t, language } = useSettings();
  const today = demo ? sample : new Date(Date.now() + 28800000).toISOString().slice(0, 10);
  const [day, setDay] = useState(today);
  const [data, setData] = useState<PlanDay>();
  const [revision, setRevision] = useState(0);
  const [working, setWorking] = useState(false);
  const [editing, setEditing] = useState<PlanDay>();
  const [auth, setAuth] = useState(false);
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!auth) setLive(false);
  }, [auth]);
  const [show, setShow] = useState(false);
  const [notice, setNotice] = useState<PlanResult["status"]>();
  const [request, setRequest] = useState<Approval>();
  const calendar = live && auth && !locked && !demo;
  const plan = data?.day === day && data.calendar === calendar ? data : undefined;
  const index = new Map(items.map((i) => [i.id, i]));
  const refresh = () => setRevision((old) => old + 1);
  function navigate(date: string) {
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || date < "1900-01-01" || date > "2100-12-31") return;
    setEditing(undefined);
    setNotice(undefined);
    setDay(date);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: revision also supports a manual refresh of remote availability.
  useEffect(() => {
    if (!peer) return;
    let current: AbortController | undefined;
    function load() {
      current?.abort();
      current = new AbortController();
      const { signal } = current;
      void peer
        ?.call("botler.work.day", { day, demo, calendar }, { signal })
        .then((value) => {
          if (!signal.aborted) setData(value);
        })
        .catch(() => {
          if (signal.aborted) return;
          setData(undefined);
          setNotice(calendar ? "offline" : "failed");
        });
    }
    load();
    const off = peer.on("botler.work.changed", load);
    return () => {
      current?.abort();
      off();
    };
  }, [day, peer, demo, calendar, revision]);
  async function run(action: () => Promise<PlanResult>) {
    if (!peer || locked || working) return;
    setWorking(true);
    setNotice(undefined);
    try {
      const result = await action();
      setNotice(result.status);
      if (result.status === "ok" || result.status === "stale") setEditing(undefined);
    } catch {
      setNotice("failed");
    } finally {
      setWorking(false);
      setRequest(undefined);
      refresh();
    }
  }
  const save = (model: PlanDay, windows: WorkWindow[]) =>
    peer &&
    void run(() =>
      peer.call("botler.work.windows", { demo, day: model.day, windows, revision: model.revision }),
    );
  const book = (model: PlanDay, id: string, action: "reserve" | "cancel" | "verify") =>
    peer &&
    void run(() =>
      peer.call("botler.work.book", {
        demo,
        day: model.day,
        calendar: model.calendar,
        id,
        operationId: crypto.randomUUID(),
        confirmed: true,
        action,
        fingerprint: model.fingerprint,
      }),
    );
  const collision = plan?.windows.some(isMeeting);
  const monday = shift(day, -((new Date(day).getUTCDay() + 6) % 7));
  const example = demo && day === sample;
  const disabled = working || plan?.limited || !!editing;
  return (
    <section className={styles.page}>
      <header className={styles.between}>
        <div>
          <h2>{t("botler.plan")}</h2>
          <p className={shared.note}>{t("botler.agenda.scope")}</p>
        </div>
        <div className={shared.actions}>
          {day !== today && (
            <Button variant="ghost" onClick={() => navigate(today)}>
              {t("botler.agenda.now")}
            </Button>
          )}
          <button
            type="button"
            className={styles.icon}
            aria-label={t("botler.agenda.before")}
            onClick={() => navigate(shift(day, -1))}
          >
            ‹
          </button>
          <input
            aria-label={t("botler.plan")}
            type="date"
            min="1900-01-01"
            max="2100-12-31"
            value={day}
            onChange={(e) => navigate(e.target.value)}
          />
          <button
            type="button"
            className={styles.icon}
            aria-label={t("botler.agenda.after")}
            onClick={() => navigate(shift(day, 1))}
          >
            ›
          </button>
        </div>
      </header>
      <div className={styles.week}>
        {Array.from({ length: 7 }, (_, i) => {
          const date = shift(monday, i);
          return (
            <button
              key={date}
              type="button"
              aria-pressed={day === date}
              onClick={() => navigate(date)}
            >
              <small>
                {date === today
                  ? t("botler.agenda.today")
                  : new Date(date).toLocaleDateString(language === "zh" ? "zh-CN" : "en-US", {
                      weekday: "short",
                      timeZone: "UTC",
                    })}
              </small>
              <strong>{Number(date.slice(-2))}</strong>
            </button>
          );
        })}
      </div>
      {locked && <small>{t("botler.agenda.readOnly")}</small>}
      {plan?.limited && <small role="alert">{t("botler.agenda.limit")}</small>}
      {notice && notice !== "ok" && (
        <div className={styles.warning} role="alert">
          {t(`botler.agenda.status.${notice}`)}{" "}
          <Button
            variant="ghost"
            onClick={() => {
              setNotice(undefined);
              refresh();
            }}
          >
            {t("botler.agenda.refresh")}
          </Button>
        </div>
      )}
      <div className={styles.columns}>
        <div className={styles.rail}>
          <div className={styles.box}>
            <div className={styles.between}>
              <h3>
                {new Date(day).toLocaleDateString(language === "zh" ? "zh-CN" : "en-US", {
                  month: "long",
                  day: "numeric",
                  timeZone: "UTC",
                })}
              </h3>
              <span className={styles.badge}>
                {t(calendar ? "botler.agenda.live" : "botler.agenda.manual")}
              </span>
            </div>
            {!calendar && <p className={shared.note}>{t("botler.agenda.hint")}</p>}
            {plan && <Timeline plan={plan} items={index} />}
            {plan &&
              !locked &&
              (editing ? (
                <Availability
                  key={day}
                  day={editing}
                  working={working}
                  save={(w) => save(editing, w)}
                  close={() => setEditing(undefined)}
                />
              ) : (
                <div>
                  <Button variant="secondary" onClick={() => setEditing(plan)}>
                    {t(plan.windows.length ? "botler.agenda.windows" : "botler.agenda.first")}
                  </Button>
                </div>
              ))}
          </div>
          {example && plan && !locked && (
            <div className={styles.box}>
              <h3>{t("botler.agenda.collision")}</h3>
              <p className={shared.note}>
                {t(collision ? "botler.agenda.collided" : "botler.agenda.simulate")}
              </p>
              <div>
                <Button
                  disabled={working || !!editing || (!collision && plan.windows.length === 48)}
                  variant="secondary"
                  onClick={() =>
                    save(
                      plan,
                      collision
                        ? plan.windows.filter((w) => !isMeeting(w))
                        : [...plan.windows, customer],
                    )
                  }
                >
                  {t(collision ? "botler.agenda.withdraw" : "botler.agenda.insert")}
                </Button>
              </div>
            </div>
          )}
          {!demo && !locked && (
            <div className={styles.box}>
              <div className={shared.actions}>
                <Button variant="ghost" aria-expanded={show} onClick={() => setShow(!show)}>
                  {t(auth ? "botler.agenda.live" : "botler.agenda.link")}
                </Button>
                {auth && (
                  <Button
                    variant="secondary"
                    disabled={working || !!editing}
                    onClick={() => {
                      setNotice(undefined);
                      setLive(!live);
                    }}
                  >
                    {t(calendar ? "botler.agenda.back" : "botler.agenda.use")}
                  </Button>
                )}
                {calendar && (
                  <Button variant="ghost" onClick={refresh}>
                    {t("botler.agenda.refresh")}
                  </Button>
                )}
              </div>
              <div hidden={!show}>
                <FeishuConnect permission="calendar" onChange={setAuth} />
              </div>
            </div>
          )}
        </div>
        <div className={styles.box}>
          <h3>{t("botler.agenda.propose")}</h3>
          <p className={shared.note}>
            {t(
              example && !collision && plan?.entries.filter((e) => e.proposed).length === 2
                ? "botler.agenda.sample"
                : "botler.agenda.rank",
            )}
          </p>
          {plan?.entries.length === 0 && <p className={shared.note}>{t("botler.empty")}</p>}
          {plan?.entries.map((entry) => {
            const { id, block, pending, proposed, reason, latest } = entry;
            const item = index.get(id);
            if (!item) return null;
            const external = block?.mode === "calendar";
            const paused = ["waiting", "closed"].includes(reason);
            return (
              <article key={id} className={styles.entry} data-state={reason}>
                <div className={styles.between}>
                  <strong>{item.title}</strong>
                  <small className={styles.badge}>{t(`botler.agenda.reason.${reason}`)}</small>
                </div>
                <div className={styles.meta}>
                  {item.project && <span>{item.project}</span>}
                  {item.deadline && (
                    <span>
                      {t("botler.field.deadline")} · {formatWorkTime(item.deadline, language)}
                    </span>
                  )}
                  {item.latestAction && (
                    <span>
                      {t("botler.field.latestAction")} ·{" "}
                      {formatWorkTime(item.latestAction, language)}
                    </span>
                  )}
                </div>
                {block && (
                  <p>
                    {t(external ? "botler.agenda.original" : "botler.agenda.saved")} ·{" "}
                    {block.day !== day && (
                      <button
                        type="button"
                        className={styles.link}
                        onClick={() => navigate(block.day)}
                      >
                        {block.day}
                      </button>
                    )}{" "}
                    <b>{span(block)}</b>
                  </p>
                )}
                {block?.eventId && (
                  <small>
                    {t("botler.agenda.event")} · {block.eventId}
                  </small>
                )}
                {pending && (
                  <p>
                    {t("botler.agenda.await")} · {pending.day} {span(pending)}
                  </p>
                )}
                {(pending || external) && !calendar && <small>{t("botler.agenda.need")}</small>}
                {!paused && !pending && (
                  <div className={styles.meta}>
                    {proposed && reason !== "transfer" && <b>{span(proposed)}</b>}
                    {locked ? (
                      t("botler.agenda.duration", { n: entry.minutes })
                    ) : (
                      <Estimate
                        key={entry.minutes}
                        working={working}
                        entry={entry}
                        save={(minutes) =>
                          peer &&
                          void run(() =>
                            peer.call("botler.work.estimate", {
                              demo,
                              id,
                              previous: entry.minutes,
                              minutes,
                            }),
                          )
                        }
                      />
                    )}
                    {latest !== null && (
                      <small>{t("botler.agenda.last", { time: time(latest) })}</small>
                    )}
                  </div>
                )}
                <div className={shared.actions}>
                  {!locked && proposed && (!external || calendar) && (
                    <Button
                      disabled={disabled}
                      variant={reason === "conflict" ? "primary" : "secondary"}
                      onClick={() => setRequest({ plan, entry, title: item.title, cancel: false })}
                    >
                      {t(
                        reason === "transfer"
                          ? "botler.agenda.checkPublish"
                          : block
                            ? "botler.agenda.move"
                            : "botler.agenda.reserve",
                      )}
                    </Button>
                  )}
                  {!locked && block && !external && !pending && (
                    <Button
                      variant="ghost"
                      disabled={disabled}
                      onClick={() => setRequest({ plan, entry, title: item.title, cancel: true })}
                    >
                      {t("botler.agenda.release")}
                    </Button>
                  )}
                  {!locked && pending && calendar && (
                    <Button
                      variant="secondary"
                      disabled={working}
                      onClick={() => book(plan, id, "verify")}
                    >
                      {t("botler.agenda.verify")}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    aria-expanded={expanded === id}
                    onClick={() => toggle(id)}
                  >
                    {t(expanded === id ? "botler.agenda.fold" : "botler.agenda.detail")}
                  </Button>
                </div>
                {expanded === id && detail(id)}
              </article>
            );
          })}
        </div>
      </div>
      {request && !locked && request.plan.calendar === calendar && (
        <Review
          request={request}
          close={() => setRequest(undefined)}
          working={working}
          approve={() =>
            book(request.plan, request.entry.id, request.cancel ? "cancel" : "reserve")
          }
        />
      )}
    </section>
  );
}
