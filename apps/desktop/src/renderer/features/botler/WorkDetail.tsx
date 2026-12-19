import type { WorkDetail as Detail, WorkAction, WorkItem, WorkMutation } from "@pibot/protocol";
import { useRpc, useSettings } from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Edits } from "./BriefCards.tsx";
import { formatWorkTime, readFields, WorkFieldsForm } from "./fields.tsx";
import { ReminderRoute } from "./ReminderRoute.tsx";
import { Finding } from "./ReviewMeetings.tsx";
import styles from "./workbench.module.css";

function actions(item: WorkItem): WorkAction[] {
  if (item.status === "done") return ["reopen"];
  if (item.status === "paused") return ["resume"];
  if (item.review || item.scenario === "bracket" || item.scenario === "corrected") {
    const steps: WorkAction[] = [];
    if (item.status !== "waiting") steps.push("hold");
    if (item.status !== "review") steps.push("submit_review");
    steps.push("release");
    if (item.scenario === "bracket") steps.push("correct_sample");
    return [...steps, "snooze"];
  }
  if (item.scenario === "schedule") {
    if (item.approved) return ["sent", "snooze"];
    if (item.status === "waiting") return ["confirm_window", "snooze"];
    return item.dependency.includes("14:00")
      ? ["approve", "snooze"]
      : ["wait", "approve", "snooze"];
  }
  if (item.approved) return ["sent", "pause"];
  const regular: WorkAction[] = ["snooze", "pause", "complete"];
  if (item.status === "waiting") return ["confirm_window", ...regular];
  if (item.dependency) regular.unshift("wait");
  return regular;
}

export function WorkDetail({
  id,
  edits,
  locked = false,
  sourcesOnly = false,
  onHandled,
  openTopic,
}: {
  id: string;
  edits?: Edits;
  locked?: boolean;
  sourcesOnly?: boolean;
  onHandled?(): void;
  openTopic?(id: string): void;
}) {
  const [correcting, setCorrecting] = useState<string>();
  const { peer } = useRpc();
  const { t, language } = useSettings();
  const [detail, setDetail] = useState<Detail>();
  const [editing, setEditing] = useState(false);
  const [draftEdit, setDraftEdit] = useState<string>();
  const dirty = draftEdit !== undefined;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"error" | "invalid" | "stale" | "deadlineOrder">();
  const write = useRef(false);
  const retry = useRef<{ signature: string; id: string } | undefined>(undefined);
  useEffect(() => {
    if (!peer || editing || dirty) return;
    const lifetime = new AbortController();
    let generation = 0;
    function refresh() {
      if (!peer) return;
      const current = ++generation;
      void peer
        .call("botler.work.get", { id }, { signal: lifetime.signal })
        .then((value) => {
          if (!lifetime.signal.aborted && current === generation && !write.current) {
            setDetail(value);
            const buffered = edits?.get(id);
            if (buffered && buffered.version === value.item.version) setDraftEdit(buffered.text);
            else if (buffered) setError("stale");
          }
        })
        .catch(() => {
          if (!lifetime.signal.aborted) setError("error");
        });
    }
    refresh();
    const unsubscribe = peer.on("botler.work.changed", (change) => {
      if (!change.id || change.id === id) refresh();
    });
    return () => {
      lifetime.abort();
      unsubscribe();
    };
  }, [peer, id, editing, dirty, edits]);

  async function mutate(
    key: string,
    run: (base: {
      operationId: string;
      id: string;
      expectedVersion: number;
    }) => Promise<WorkMutation>,
  ) {
    if (locked || !detail || write.current) return;
    const signature = JSON.stringify([key, detail.item.version]);
    if (retry.current?.signature !== signature)
      retry.current = { signature, id: crypto.randomUUID() };
    write.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const result = await run({
        operationId: retry.current.id,
        id,
        expectedVersion: detail.item.version,
      });
      retry.current = undefined;
      setDetail(result.detail);
      if (result.outcome === "stale" || result.outcome === "invalid") setError(result.outcome);
      else {
        setEditing(false);
        setCorrecting(undefined);
        if (key.startsWith("route:") || key.startsWith("revoke:") || key.startsWith("correct:")) {
          if (draftEdit !== undefined)
            edits?.set(id, { text: draftEdit, version: result.detail.item.version });
        } else {
          setDraftEdit(undefined);
          edits?.delete(id);
          if (key.startsWith("act:")) onHandled?.();
        }
      }
    } catch {
      setError("error");
    } finally {
      write.current = false;
      setBusy(false);
    }
  }

  if (!detail || !peer) return <p role="status">{t(error ? "botler.error" : "common.loading")}</p>;
  const { item, evidence, activity } = detail;
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      const fields = editing ? readFields(event.currentTarget) : undefined;
      if (fields?.deadline && fields.latestAction && fields.latestAction > fields.deadline) {
        setError("deadlineOrder");
        return;
      }
      const body = draftEdit;
      void mutate(JSON.stringify([fields, body]), (base) =>
        peer.call("botler.work.update", { ...base, fields, draft: body }),
      );
    } catch {
      setError("error");
    }
  };

  const bracket = !!item.review || item.scenario === "bracket" || item.scenario === "corrected";
  const facts = (
    <dl className={styles.facts}>
      {(
        [
          "deadline",
          "latestAction",
          "dependency",
          "followUp",
          "stopCondition",
          "owner",
          "recipient",
        ] as const
      ).map((key) =>
        item[key] ? (
          <div key={key}>
            <dt>{t(`botler.field.${key}`)}</dt>
            <dd>
              {key === "deadline" || key === "latestAction"
                ? formatWorkTime(item[key], language)
                : item[key]}
            </dd>
          </div>
        ) : null,
      )}
      {item.nextCheck && (
        <div>
          <dt>
            {t("botler.next")} · {t("botler.shanghai")}
          </dt>
          <dd>{formatWorkTime(item.nextCheck, language)}</dd>
        </div>
      )}
    </dl>
  );
  const evidencePanel = evidence.length > 0 && (
    <details open={sourcesOnly || bracket}>
      <summary>
        {t("botler.source")} · {evidence.length}
      </summary>
      <ul className={styles.evidence}>
        {evidence.map((entry) => (
          <li key={entry.id}>
            {!item.demo && <small>{entry.meetingTitle ?? t(`botler.${entry.source}`)}</small>}
            <p>{entry.revoked ? t("botler.revoked") : entry.text}</p>
            {!entry.revoked && !locked && (!item.demo || sourcesOnly) && (
              <button
                type="button"
                className={styles.link}
                onClick={() => setCorrecting(entry.grantId)}
              >
                {t("botler.editSource")}
              </button>
            )}
            {correcting === entry.grantId && !locked && !entry.revoked && (
              <form
                className={styles.draftLabel}
                onSubmit={(event) => {
                  event.preventDefault();
                  const text = String(new FormData(event.currentTarget).get("source") ?? "").trim();
                  if (text)
                    void mutate("correct:" + entry.grantId + text, (base) =>
                      peer.call("botler.work.correct", {
                        ...base,
                        grantId: entry.grantId,
                        text,
                      }),
                    );
                }}
              >
                <textarea
                  aria-label={t("botler.editSource")}
                  name="source"
                  defaultValue={entry.text ?? ""}
                  maxLength={8000}
                  required
                />
                <Button type="submit" disabled={busy}>
                  {t("common.save")}
                </Button>
              </form>
            )}
            {!entry.revoked && !locked && (!item.demo || sourcesOnly) && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void mutate(`revoke:${entry.grantId}`, (base) =>
                    peer.call("botler.work.revoke", { ...base, grantId: entry.grantId }),
                  )
                }
              >
                {t("botler.revoke")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
  return (
    <div className={styles.detail}>
      <strong>
        {item.title} · {t(`botler.status.${item.status}`)}
      </strong>
      {item.topicId && openTopic && (
        <Button variant="ghost" onClick={() => item.topicId && openTopic(item.topicId)}>
          {t("botler.history")}
        </Button>
      )}
      {!sourcesOnly &&
        (item.demo ? (
          <details>
            <summary>{t("botler.details")}</summary>
            {facts}
          </details>
        ) : (
          facts
        ))}
      {item.review && <Finding review={item.review} />}
      {!item.demo && !sourcesOnly && (
        <ReminderRoute
          detail={detail}
          locked={locked || busy || editing || dirty}
          save={(binding) =>
            void mutate("route:" + JSON.stringify(binding), (base) =>
              peer.call("botler.work.route", { ...base, binding }),
            )
          }
        />
      )}
      {item.currentReminder && (
        <p role="status" className={styles.reminder}>
          {t(`botler.reminder.${item.currentReminder}`)}
        </p>
      )}
      {detail.windowConfirmed && <p className={styles.note}>{t("botler.windowConfirmed")}</p>}
      {sourcesOnly && <>{evidencePanel}</>}
      {!sourcesOnly && (
        <>
          {!bracket && (
            <form onSubmit={save}>
              {editing && <WorkFieldsForm fields={item} />}
              <label className={styles.draftLabel}>
                <span>{t("botler.draft")}</span>
                <textarea
                  readOnly={locked}
                  maxLength={12000}
                  rows={3}
                  value={draftEdit ?? detail.draft}
                  onChange={(event) => {
                    const text = event.currentTarget.value;
                    setDraftEdit(text);
                    edits?.set(id, { text, version: item.version });
                  }}
                />
              </label>
              {!locked && (
                <div className={styles.actions}>
                  <Button type="submit" variant="secondary" disabled={busy || (!editing && !dirty)}>
                    {t("common.save")}
                  </Button>
                  <Button
                    variant="ghost"
                    type="button"
                    disabled={busy}
                    onClick={() => setEditing((value) => !value)}
                  >
                    {t(editing ? "common.cancel" : "workspace.edit")}
                  </Button>
                </div>
              )}
            </form>
          )}
          {error && (
            <p role="alert" className={styles.warning}>
              {t(`botler.${error}`)}
            </p>
          )}
          <div className={styles.actions}>
            {item.recipient && <small>{t("botler.notSent")}</small>}
            {!locked &&
              !item.scenario &&
              !item.approved &&
              item.status !== "paused" &&
              item.status !== "waiting" &&
              item.status !== "done" &&
              !!(draftEdit ?? detail.draft).trim() && (
                <Button
                  type="button"
                  disabled={busy || editing}
                  onClick={() =>
                    void mutate("act:approve", (base) =>
                      peer.call("botler.work.act", {
                        ...base,
                        action: "approve",
                        draft: draftEdit,
                      }),
                    )
                  }
                >
                  {t("botler.action.approve")}
                </Button>
              )}
            {!locked &&
              actions(item).map((action) => (
                <Button
                  key={action}
                  variant={action === "pause" ? "ghost" : "secondary"}
                  disabled={busy || editing || (action === "sent" && dirty)}
                  onClick={() => {
                    const body = draftEdit;
                    void mutate("act:" + JSON.stringify([action, body]), (base) =>
                      peer.call("botler.work.act", { ...base, action, draft: body }),
                    );
                  }}
                >
                  {t(
                    action === "confirm_window" && item.demo
                      ? "botler.demoWindow"
                      : action === "complete" && item.demo && item.recipient
                        ? "botler.action.sent"
                        : `botler.action.${action}`,
                  )}
                </Button>
              ))}
          </div>
          {evidencePanel}
          <details>
            <summary>{t("botler.activity")}</summary>
            <ol className={styles.activity}>
              {activity.map((entry) => (
                <li key={entry.id}>
                  <time>{formatWorkTime(entry.at, language)}</time> {t(`botler.log.${entry.kind}`)}
                </li>
              ))}
            </ol>
          </details>
        </>
      )}
      {sourcesOnly && error && <p role="alert">{t(`botler.${error}`)}</p>}
    </div>
  );
}
