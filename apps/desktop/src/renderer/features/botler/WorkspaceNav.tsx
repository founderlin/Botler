import { hostPlatform, useNavigation, useSettings } from "@pibot/renderer-kit";
import { Icon, type IconName } from "@pibot/ui";
import { useState } from "react";
import type { Topic } from "./use-workspace.tsx";
import styles from "./workbench.module.css";

export type Page =
  | "home"
  | "work"
  | "records"
  | "routines"
  | "meetings"
  | "plan"
  | "pilot"
  | "feishu"
  | "memory"
  | "projects"
  | "archive"
  | "search";
const links = [
  ["pilot", "users"],
  ["feishu", "message"],
  ["work", "inbox"],
  ["routines", "clock"],
  ["records", "audit"],
  ["meetings", "users"],
  ["plan", "calendar"],
  ["memory", "memoryGraph"],
] as const;
export function Toggle({ click }: { click(): void }) {
  const { t } = useSettings();
  return (
    <button
      type="button"
      onClick={click}
      title={t("botler.toggle")}
      aria-label={t("botler.toggle")}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        aria-hidden="true"
      >
        <rect x="3" y="4" width="18" height="16" rx="2.5" />
        <path d="M10 4v16" />
      </svg>
    </button>
  );
}
export function WorkspaceNav({
  count,
  page,
  project,
  projects,
  topics,
  demo,
  locked,
  go,
  close,
  newChat,
  newProject,
  openTopic,
  preferences,
}: {
  count: number;
  page: Page;
  project: string;
  projects: string[];
  topics: Topic[];
  demo: boolean;
  locked: boolean;
  go(page: Page, project?: string): void;
  close(): void;
  newChat(): void;
  newProject(): void;
  openTopic(id: string): void;
  preferences(): void;
}) {
  const { t } = useSettings();
  const { openSettings } = useNavigation();
  const [closed, setClosed] = useState<string[]>([]);
  const group = (key: "workspace" | "projects" | "recent") => (
    <div className={styles.group}>
      <button
        type="button"
        aria-expanded={!closed.includes(key)}
        onClick={() =>
          setClosed((old) => (old.includes(key) ? old.filter((k) => k !== key) : [...old, key]))
        }
      >
        {t(`botler.${key}`)}
        <Icon name={closed.includes(key) ? "chevronRight" : "chevron"} size={12} />
      </button>
      {key === "projects" && !demo && !locked && (
        <button
          type="button"
          title={t("botler.projectAdd")}
          aria-label={t("botler.projectAdd")}
          onClick={newProject}
        >
          <Icon name="plus" size={15} />
        </button>
      )}
    </div>
  );
  const row = (
    icon: IconName,
    label: string,
    click: () => void,
    current = false,
    tag?: string | number,
  ) => (
    <button
      type="button"
      key={label}
      title={label}
      aria-current={current ? "page" : undefined}
      onClick={click}
    >
      <Icon name={icon} size={16} />
      <span>{label}</span>
      {tag && <small>{tag}</small>}
    </button>
  );
  return (
    <>
      <button
        type="button"
        className={styles.scrim}
        onClick={close}
        aria-label={t("botler.toggle")}
      />
      <aside className={styles.rail}>
        <div className={styles.railTop}>
          <Toggle click={close} />
          <button
            type="button"
            title={t("botler.newChat")}
            aria-label={t("botler.newChat")}
            onClick={newChat}
          >
            <Icon name="plus" />
          </button>
        </div>
        <nav>
          {row(
            "search",
            t("botler.search"),
            () => go("search"),
            page === "search",
            hostPlatform() === "darwin" ? "⌘ K" : "Ctrl K",
          )}
          {row("home", t("botler.home"), () => go("home"), page === "home")}
          {!demo &&
            row("puzzle", t("botler.plugins"), () => {
              if (window.innerWidth <= 740) close();
              openSettings("remote");
            })}
          {group("workspace")}
          {!closed.includes("workspace") &&
            links
              .filter(([key]) => !demo || (key !== "feishu" && key !== "pilot"))
              .map(([key, icon]) =>
                row(
                  icon,
                  t(`botler.${key}`),
                  () => go(key),
                  page === key,
                  key === "work" && count ? count : undefined,
                ),
              )}
          {group("projects")}
          {!closed.includes("projects") &&
            projects.map((name, index) =>
              row(
                (["box", "briefcase", "camera"] as const)[index % 3] ?? "folder",
                name,
                () => go("projects", name),
                page === "projects" && project === name,
              ),
            )}
          {!demo && (
            <>
              {group("recent")}
              {!closed.includes("recent") && (
                <>
                  {topics.slice(0, 6).map((topic) => (
                    <button
                      key={topic.id}
                      type="button"
                      onClick={() => openTopic(topic.id)}
                      title={topic.title ?? t("botler.chat")}
                    >
                      <Icon name="message" size={15} />
                      <span>{topic.title || t("botler.chat")}</span>
                    </button>
                  ))}
                  {row("archive", t("botler.archive"), () => go("archive"), page === "archive")}
                </>
              )}
            </>
          )}
        </nav>
        {row("settings", t("botler.connections"), preferences)}
      </aside>
    </>
  );
}
