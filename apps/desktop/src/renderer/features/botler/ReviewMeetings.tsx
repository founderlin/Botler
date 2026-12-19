import type { MeetingReview, WorkMaterial } from "@pibot/protocol";
import { useRpc, useSettings } from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { useState } from "react";
import styles from "./workbench.module.css";

export function Finding({ review: r }: { review: MeetingReview }) {
  const { t } = useSettings();
  return (
    <section className={styles.finding}>
      <strong>{t("botler.investigate")}</strong>
      <p>
        {r.delta !== null
          ? t("botler.measure", { depth: r.depth ?? 0, limit: r.limit ?? 0 }) + " "
          : ""}
        {r.result === "gap"
          ? t("botler.gap", { delta: r.delta ?? 0 })
          : t(`botler.finding.${r.result}`)}
      </p>
      {r.drawing && <p>{t("botler.drawing")}</p>}
      {r.shoot && <p>{t("botler.shoot")}</p>}
      <p className={styles.note}>{t("botler.reviewAsk")}</p>
    </section>
  );
}

function suggestedDeadline(meetings: WorkMaterial[]) {
  const text = meetings.map((m) => m.body).join("\n");
  if (!/(?:周四|星期四|Thursday).{0,10}11\s*(?:点|:00|：00|am)/i.test(text)) return "";
  const local = new Date(Date.now() + 8 * 3600000);
  local.setUTCDate(local.getUTCDate() + ((4 - local.getUTCDay() + 7) % 7));
  local.setUTCHours(11, 0, 0, 0);
  if (local.getTime() <= Date.now() + 8 * 3600000) local.setUTCDate(local.getUTCDate() + 7);
  return local.toISOString().slice(0, 16);
}

export function ReviewMeetings({
  meetings,
  topicId,
  open,
  run,
}: {
  meetings: WorkMaterial[];
  topicId?: string;
  open(id: string): void;
  run(action: () => Promise<void>): void;
}) {
  const { t } = useSettings();
  const { peer } = useRpc();
  const [selected, pick] = useState<string[]>();
  const chosen = selected ?? meetings.slice(0, 3).map((m) => m.id);
  const current = meetings.filter((m) => chosen.includes(m.id));
  const [busy, setBusy] = useState(false);
  if (meetings.length < 3) return <p className={styles.note}>{t("botler.reviewNeed")}</p>;
  return (
    <form
      className={styles.finding}
      onSubmit={(event) => {
        event.preventDefault();
        if (!peer || busy || current.length !== 3) return;
        const fields = new FormData(event.currentTarget);
        setBusy(true);
        run(async () => {
          try {
            const result = await peer.call("botler.work.review", {
              operationId: crypto.randomUUID(),
              meetingIds: current.map((m) => m.id),
              title: String(fields.get("title")).trim(),
              deadline: new Date(String(fields.get("deadline")) + ":00+08:00").toISOString(),
              topicId,
            });
            open(result.detail.item.id);
          } finally {
            setBusy(false);
          }
        });
      }}
    >
      <strong>{t("botler.investigate")}</strong>
      <p className={styles.note}>{t("botler.reviewScope")}</p>
      <div className={styles.choices}>
        {meetings.map((m) => (
          <label key={m.id}>
            <input
              type="checkbox"
              checked={chosen.includes(m.id)}
              onChange={(event) =>
                pick([
                  ...current.map((c) => c.id).filter((id) => id !== m.id),
                  ...(event.currentTarget.checked ? [m.id] : []),
                ])
              }
            />
            {m.title}
          </label>
        ))}
      </div>
      <div className={styles.actions}>
        <input
          name="title"
          aria-label={t("botler.reviewTitle")}
          defaultValue={t("botler.reviewTitle")}
          maxLength={200}
          required
        />
        <label>
          {t("botler.shanghai")}{" "}
          <input
            type="datetime-local"
            name="deadline"
            key={chosen.join()}
            defaultValue={suggestedDeadline(current)}
            required
          />
        </label>
        <Button type="submit" disabled={current.length !== 3 || busy}>
          {t("botler.reviewStart", { count: current.length })}
        </Button>
      </div>
    </form>
  );
}
