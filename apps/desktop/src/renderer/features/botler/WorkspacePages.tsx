import type { WorkActivity, WorkItem, WorkMaterial } from "@pibot/protocol";
import { useNavigation, useRpc, useSettings } from "@pibot/renderer-kit";
import { RoutinesPage } from "@pibot/routines/ui";
import { Button, Icon } from "@pibot/ui";
import { useState } from "react";
import { type Edits, Summary } from "./BriefCards.tsx";
import { DemoRoutines } from "./DemoRoutines.tsx";
import { MinutesImport } from "./FeishuConnect.tsx";
import { FeishuDesk } from "./FeishuDesk.tsx";
import { formatWorkTime } from "./fields.tsx";
import { PlanPage } from "./PlanPage.tsx";
import { ReviewMeetings } from "./ReviewMeetings.tsx";
import { TeamPage } from "./TeamPage.tsx";
import type { Topic } from "./use-workspace.tsx";
import { WorkDetail } from "./WorkDetail.tsx";
import type { Page } from "./WorkspaceNav.tsx";
import styles from "./workbench.module.css";

export function WorkspacePages({
  page,
  items,
  entries,
  project,
  expanded,
  edits,
  demo,
  locked,
  projects,
  meetings,
  topicId,
  topics,
  query,
  setQuery,
  botId,
  refresh,
  openTopic,
  toggle,
  create,
  add,
  more,
  run,
}: {
  page: Page;
  items: WorkItem[];
  entries: WorkActivity[];
  project: string;
  expanded?: string;
  edits: Edits;
  demo: boolean;
  locked: boolean;
  projects: WorkMaterial[];
  meetings: WorkMaterial[];
  topicId?: string;
  topics: Topic[];
  query: string;
  setQuery(value: string): void;
  botId?: string;
  refresh(): void;
  openTopic(id: string): void;
  toggle(id: string): void;
  create(meeting?: WorkMaterial): void;
  add(kind: WorkMaterial["kind"]): void;
  more?: () => void;
  run(action: () => Promise<void>): void;
}) {
  const { t, language } = useSettings();
  const { peer } = useRpc();
  const { openBotPanel } = useNavigation();
  const [filter, setFilter] = useState<"all" | WorkItem["status"]>("all");
  const [removing, setRemoving] = useState<string>();

  const match = (text: string) =>
    page !== "search" || text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  const detail = (id: string) => (
    <WorkDetail
      key={id}
      id={id}
      sourcesOnly={page === "memory" || page === "meetings"}
      locked={locked}
      edits={edits}
      openTopic={openTopic}
    />
  );
  const row = (item: WorkItem) => (
    <article className={styles.card} key={item.id}>
      <button
        type="button"
        className={styles.cardToggle}
        aria-expanded={expanded === item.id}
        onClick={() => toggle(item.id)}
      >
        <span className={styles.cardCopy}>
          <strong>{item.title}</strong>
          <span>
            {page === "memory" ? (
              `${t(item.withdrawn ? "botler.sourceMissing" : "botler.sourceTitle")} · ${item.evidenceCount}`
            ) : (
              <Summary item={item} />
            )}
          </span>
        </span>
        {item.deadline && <time>{formatWorkTime(item.deadline, language)}</time>}
        <span className={styles.note}>{t(`botler.status.${item.status}`)}</span>
        <Icon name="chevron" size={14} />
      </button>
      {expanded === item.id && detail(item.id)}
    </article>
  );
  const remove = (m: WorkMaterial) =>
    !locked &&
    (removing === m.id ? (
      <div className={styles.actions}>
        <small>{t(m.kind === "meeting" ? "botler.deleteMeeting" : "botler.removeProject")}</small>
        <Button
          variant="secondary"
          onClick={() =>
            run(async () => {
              if (!peer) return;
              const { ok } = await peer.call("botler.work.removeMaterial", { id: m.id });
              if (!ok) throw Error("unable_to_remove");
              setRemoving(undefined);
              refresh();
            })
          }
        >
          {t("botler.confirmDelete")}
        </Button>
        <Button variant="ghost" onClick={() => setRemoving(undefined)}>
          {t("common.cancel")}
        </Button>
      </div>
    ) : (
      <Button variant="ghost" onClick={() => setRemoving(m.id)}>
        {t("botler.unlink")}
      </Button>
    ));
  const material = projects.find((p) => p.title === project);
  const filtered = items.filter((i) => {
    switch (page) {
      case "projects":
        return i.project === project;
      case "work":
        return filter === "all" || i.status === filter;
      case "memory":
        return i.evidenceCount > 0;
      case "meetings":
        return demo ? i.evidenceCount > 0 : !!i.review;
      case "search":
        return match([i.title, i.project, i.owner, i.dependency, i.followUp].join(" "));
      default:
        return false;
    }
  });
  if (page === "pilot" && !demo) return <TeamPage locked={locked} />;
  if (page === "feishu" && !demo) return <FeishuDesk locked={locked} />;
  if (page === "routines")
    return demo ? (
      <DemoRoutines locked={locked} />
    ) : (
      <RoutinesPage readOnly={locked} botId={botId} />
    );
  if (page === "plan")
    return (
      <PlanPage
        demo={demo}
        locked={locked}
        items={items}
        expanded={expanded}
        detail={detail}
        toggle={toggle}
      />
    );
  const empty = <p className={styles.note}>{t("botler.empty")}</p>;
  return (
    <section className={styles.content}>
      <h2>{page === "projects" ? project : t(`botler.${page}`)}</h2>
      {page === "search" && (
        <input
          className={styles.search}
          type="search"
          aria-label={t("botler.search")}
          placeholder={t("botler.search")}
          value={query}
          maxLength={200}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      )}
      {(page === "work" || page === "projects") && (
        <div className={styles.actions}>
          {page === "work" && (
            <label className={styles.filter}>
              <select
                value={filter}
                aria-label={t("botler.work")}
                onChange={(e) => setFilter(e.currentTarget.value as typeof filter)}
              >
                {(
                  ["all", "decision", "review", "waiting", "active", "paused", "done"] as const
                ).map((status) => (
                  <option key={status} value={status}>
                    {t(status === "all" ? "botler.all" : `botler.status.${status}`)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!demo && !locked && (
            <Button variant="secondary" onClick={() => create()}>
              {t("botler.new")}
            </Button>
          )}
          {page === "projects" && material && remove(material)}
        </div>
      )}
      {page === "records" && (
        <>
          {entries.length === 0 && empty}
          {entries.map((entry) => (
            <div key={entry.id}>
              <button
                type="button"
                className={styles.cardToggle}
                onClick={() => toggle(entry.workId)}
              >
                <time>{formatWorkTime(entry.at, language)}</time>
                <strong>{entry.title}</strong>
                {t(`botler.log.${entry.kind}`)}
              </button>
            </div>
          ))}
          {expanded && detail(expanded)}
          {more && (
            <Button variant="ghost" onClick={more}>
              {t("botler.more")}
            </Button>
          )}
        </>
      )}
      {page === "meetings" && !demo && !locked && (
        <div className={styles.actions}>
          <Button variant="secondary" onClick={() => add("meeting")}>
            {t("botler.meetingAdd")}
          </Button>
          <MinutesImport />
        </div>
      )}
      {page === "meetings" && !demo && !locked && meetings.length > 0 && (
        <ReviewMeetings
          topicId={topicId}
          meetings={meetings}
          run={run}
          open={(id) => {
            refresh();
            if (expanded !== id) toggle(id);
          }}
        />
      )}
      {page === "meetings" && filtered.map(row)}
      {(page === "meetings" || page === "search") &&
        meetings
          .filter((m) => match(m.title + " " + m.body))
          .map((m) => (
            <details className={styles.extra} key={m.id}>
              <summary>{m.title}</summary>
              <time>{formatWorkTime(m.createdAt, language)}</time>
              <p className={styles.pre}>{m.body}</p>
              {!locked && (
                <Button variant="secondary" onClick={() => create(m)}>
                  {t("botler.newMeetingRef")}
                </Button>
              )}
              {remove(m)}
            </details>
          ))}
      {page === "meetings" && !demo && !meetings.length && empty}
      {(page === "search" || page === "archive") && !demo && (
        <>
          {topics.map((topic) => (
            <button
              type="button"
              key={topic.id}
              className={styles.cardToggle}
              onClick={() =>
                run(async () => {
                  if (!peer || !botId) return;
                  if (page === "archive")
                    await peer.call("topics.restore", { botId, topicId: topic.id });
                  openTopic(topic.id);
                })
              }
            >
              <Icon name="message" size={16} />
              {topic.title || t("botler.chat")}
              {page === "archive" && <span>{t("botler.restore")}</span>}
            </button>
          ))}
          {page === "archive" && !topics.length && empty}
          {botId && (
            <Button variant="ghost" onClick={() => openBotPanel(botId, "topics")}>
              {t("botler.moreTopics")}
            </Button>
          )}
        </>
      )}
      {page !== "meetings" && filtered.map(row)}
      {!filtered.length && ["work", "memory", "projects"].includes(page) && empty}
    </section>
  );
}
