import type { WorkMaterial } from "@pibot/protocol";
import { Overlay, useNavigation, useSettings } from "@pibot/renderer-kit";
import { Icon } from "@pibot/ui";
import { type RefObject, useRef, useState } from "react";
import { AttachmentMenu } from "../chat/composer/AttachmentMenu.tsx";
import { AttachmentDrafts, AttachmentIssues } from "../chat/composer/Attachments.tsx";
import { type DraftAttachment, useAttachments } from "../chat/composer/useAttachments.ts";
import { formatWorkTime } from "./fields.tsx";
import styles from "./workbench.module.css";

export function meetingFile(meeting: WorkMaterial) {
  const title = meeting.title.replace(/[\\/\p{Cc}\p{Cf}:*?"<>|]/gu, "_");
  return new File([meeting.body], title + ".txt", { type: "text/plain" });
}

export function Composer({
  input,
  text,
  setText,
  placeholder,
  busy,
  stop,
  send,
  demo,
  planning,
  setMode,
  meetings,
}: {
  input: RefObject<HTMLTextAreaElement | null>;
  text: string;
  setText(value: string): void;
  placeholder: string;
  busy: boolean;
  stop?: () => void;
  send(files: DraftAttachment[], clear: () => void): void;
  demo: boolean;
  planning: boolean;
  setMode(value: boolean): void;
  meetings: WorkMaterial[];
}) {
  const { t, language } = useSettings();
  const { openSettings } = useNavigation();
  const picker = useRef<HTMLInputElement>(null);
  const [query, search] = useState<string>();
  const canAttach = !demo && !planning;
  const files = useAttachments(true, busy || !canAttach);
  const hasFiles = files.drafts.length > 0;
  const disabled = busy || files.reading || (!text.trim() && !hasFiles);
  const matches =
    query === undefined
      ? []
      : meetings.filter((m) => m.title.toLowerCase().includes(query.trim().toLowerCase()));
  const focus = () => input.current?.focus();
  const add = (items: File[]) => {
    void files.add(items);
    focus();
  };
  return (
    <div className={styles.inputWrap}>
      <AttachmentIssues
        issues={files.issues}
        dismiss={files.dismissIssue}
        openModels={() => openSettings("models")}
      />
      <AttachmentDrafts drafts={files.drafts} disabled={busy} remove={files.remove} />
      {files.reading && <small role="status">{t("attachments.reading")}</small>}
      <form
        className={styles.pill}
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) send(files.drafts, files.clear);
        }}
      >
        {canAttach && (
          <>
            <input
              type="file"
              hidden
              multiple
              ref={picker}
              onChange={(event) => {
                add(Array.from(event.currentTarget.files ?? []));
                event.currentTarget.value = "";
              }}
            />
            <AttachmentMenu
              label={t("attachments.menu")}
              disabled={busy || files.reading}
              items={[
                {
                  id: "files",
                  label: t("botler.attachFiles"),
                  icon: <Icon name="file" size={16} />,
                  select: () => picker.current?.click(),
                },
                {
                  id: "meeting",
                  label: t("botler.reference"),
                  icon: <Icon name="calendar" size={16} />,
                  select: () => search(""),
                },
              ]}
            />
          </>
        )}
        <textarea
          ref={input}
          disabled={busy}
          rows={1}
          maxLength={7600}
          aria-label={t("botler.placeholder")}
          placeholder={planning ? t("botler.planHint") : placeholder}
          value={text}
          onChange={(event) => setText(event.currentTarget.value)}
          onPaste={(event) => {
            if (!canAttach || !event.clipboardData.files.length || files.reading) return;
            event.preventDefault();
            add(Array.from(event.clipboardData.files));
          }}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              event.keyCode !== 229
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {!demo && !hasFiles && !files.reading && (
          <button
            className={styles.planMode}
            type="button"
            aria-label={t("botler.onlyPlan")}
            aria-pressed={planning}
            title={t(planning ? "botler.resumeExecution" : "botler.planHint")}
            disabled={busy}
            onClick={() => {
              files.clear();
              setMode(!planning);
              focus();
            }}
          >
            <Icon name={planning ? "check" : "plan"} size={15} />
            <span>{t("botler.onlyPlan")}</span>
          </button>
        )}
        {stop ? (
          <button type="button" aria-label={t("botler.stop")} onClick={stop}>
            <Icon name="stop" />
          </button>
        ) : (
          <button
            className={styles.send}
            aria-label={t("botler.submit")}
            title={t("botler.sendHint")}
            type="submit"
            disabled={disabled}
          >
            <Icon name="arrow" size={20} />
          </button>
        )}
      </form>
      {query !== undefined && (
        <Overlay
          title={t("botler.reference")}
          icon="calendar"
          close={() => {
            search(undefined);
            focus();
          }}
        >
          {meetings.length === 0 ? (
            <p>{t("botler.noMeetings")}</p>
          ) : (
            <>
              <input
                className={styles.search}
                type="search"
                aria-label={t("botler.search")}
                placeholder={t("botler.search")}
                value={query}
                onChange={(e) => search(e.currentTarget.value)}
              />
              <div className={styles.meetingList}>
                {matches.map((m) => (
                  <button
                    type="button"
                    key={m.id}
                    onClick={() => {
                      search(undefined);
                      add([meetingFile(m)]);
                    }}
                  >
                    <span>{m.title}</span>
                    <small>{formatWorkTime(m.createdAt, language)}</small>
                  </button>
                ))}
                {!matches.length && <p>{t("botler.noMatches")}</p>}
              </div>
            </>
          )}
        </Overlay>
      )}
    </div>
  );
}
