import type { WorkItem } from "@pibot/protocol";
import { useSettings } from "@pibot/renderer-kit";
import { Icon } from "@pibot/ui";
import { useEffect, useState } from "react";
import { formatWorkTime } from "./fields.tsx";
import { WorkDetail } from "./WorkDetail.tsx";
import styles from "./workbench.module.css";

export type Edits = Map<string, { text: string; version: number }>;
export function needsDecision(item: WorkItem) {
  return (
    !item.snoozedUntil &&
    (item.status === "decision" || item.status === "review" || !!item.currentReminder)
  );
}
export function Summary({ item }: { item: WorkItem }) {
  const { t } = useSettings();
  if (item.snoozedUntil) return t("botler.timed");
  if (item.status === "done")
    return t(item.scenario === "schedule" ? "botler.sentHint" : "botler.status.done");
  if (item.status === "waiting" || item.status === "paused")
    return t(`botler.status.${item.status}`);
  if (item.review)
    return item.review.result === "gap"
      ? t("botler.gap", { delta: item.review.delta ?? 0 })
      : t(`botler.finding.${item.review.result}`);
  if (item.withdrawn) return t("botler.sourceMissing");
  if (item.approved) return t("botler.approved");
  if (item.scenario === "corrected") return t("botler.corrected");
  if (item.scenario === "bracket")
    return t(item.status === "review" ? "botler.reviewing" : "botler.bracket");
  if (item.scenario === "schedule")
    return t(item.dependency.includes("14:00") ? "botler.window" : "botler.schedule");
  return item.dependency || item.project || t(`botler.status.${item.status}`);
}
function Deadline({ item, now }: { item: WorkItem; now: string }) {
  const { language, t } = useSettings();
  const due = item.deadline;
  if (!due) return <span>{t(`botler.status.${item.status}`)}</span>;
  const shanghai = (value: string) => new Date(Date.parse(value) + 28800000).toISOString();
  const day = (value: string) => Date.parse(shanghai(value).slice(0, 10));
  const days = (day(due) - day(now)) / 86400000;
  const time = shanghai(due).slice(11, 16);
  return (
    <time data-urgent={days <= 0} dateTime={due}>
      {days === 0
        ? t("botler.today", { time })
        : days === 1
          ? t("botler.tomorrow", { time })
          : formatWorkTime(due, language)}
    </time>
  );
}

export function BriefCards({
  items,
  expanded,
  toggle,
  now,
  edits,
  locked,
  openWork,
  openRecords,
  openTopic,
}: {
  items: WorkItem[];
  expanded?: string;
  toggle(id: string): void;
  now: string;
  edits: Edits;
  locked: boolean;
  openWork(): void;
  openRecords(id: string): void;
  openTopic(id: string): void;
}) {
  const { t } = useSettings();
  const [menu, setMenu] = useState<string>();
  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => {
      if (event.target instanceof Element && !event.target.closest("[data-card-menu]"))
        setMenu(undefined);
    };
    const closeMenu = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopImmediatePropagation();
        setMenu(undefined);
      }
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", closeMenu, true);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", closeMenu, true);
    };
  }, [menu]);
  const active = items.find((i) => i.id === expanded);
  const decisions = items
    .filter(needsDecision)
    .sort((a, b) => (a.deadline ?? "~").localeCompare(b.deadline ?? "~"));
  const rows = items.filter(
    (i) =>
      !needsDecision(i) &&
      (!i.demo ||
        i.scenario === "schedule" ||
        !!i.review ||
        i.scenario === "corrected" ||
        i.scenario === "bracket"),
  );
  const shown = decisions.slice(0, 2);
  return (
    <>
      {shown.length > 0 && (
        <div className={styles.cards}>
          {shown.map((item) => (
            <article key={item.id} className={styles.tile} data-open={item.id === expanded}>
              <button
                type="button"
                className={styles.tileBody}
                onClick={() => toggle(item.id)}
                aria-expanded={expanded === item.id}
              >
                <strong>{item.title}</strong>
                <span>
                  <Summary item={item} />
                </span>
                <footer>
                  <Deadline item={item} now={now} />
                  <b>
                    {t(item.status === "review" ? "botler.reviewGo" : "botler.decisionGo")}
                    <Icon size={12} name="chevron" />
                  </b>
                </footer>
              </button>
              <button
                type="button"
                data-card-menu=""
                className={styles.tileMore}
                aria-label={t("botler.options")}
                onClick={() => setMenu(menu === item.id ? undefined : item.id)}
              >
                <Icon name="more" size={15} />
              </button>
              {menu === item.id && (
                <div data-card-menu="" className={styles.pop}>
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(undefined);
                      toggle(item.id);
                    }}
                  >
                    {t("botler.details")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(undefined);
                      openRecords(item.id);
                    }}
                  >
                    {t("botler.records")}
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {rows.slice(0, 3).map((item) => (
        <button
          key={item.id}
          type="button"
          className={styles.result}
          aria-expanded={expanded === item.id}
          onClick={() => toggle(item.id)}
        >
          <Icon name={item.status === "done" ? "check" : "clock"} size={15} />
          {item.title}
          <span>
            <Summary item={item} />
          </span>
          <Icon name="chevron" size={13} />
        </button>
      ))}
      {(rows.length > 3 || decisions.length > 2) && (
        <button type="button" className={styles.result} onClick={openWork}>
          {t("botler.track")} · {items.length}
        </button>
      )}
      {active && (
        <article className={styles.panel}>
          <WorkDetail
            key={active.id}
            id={active.id}
            edits={edits}
            locked={locked}
            openTopic={openTopic}
            onHandled={() => toggle(active.id)}
          />
        </article>
      )}
    </>
  );
}
