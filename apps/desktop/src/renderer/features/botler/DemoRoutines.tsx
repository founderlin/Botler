import { useSettings } from "@pibot/renderer-kit";
import { Button, Switch } from "@pibot/ui";
import { useState } from "react";
import plan from "./plan.module.css";
import styles from "./workbench.module.css";

type Rule = {
  id: string;
  name: string;
  instructions: string;
  repeat: "weekdays" | "daily" | "today";
  time: string;
  enabled: boolean;
};
export function DemoRoutines({ locked }: { locked: boolean }) {
  const { t } = useSettings();
  const [rules, setRules] = useState<Rule[]>(() => [
    {
      id: "brief",
      name: t("botler.routine.morning"),
      instructions: t("botler.routine.first"),
      repeat: "weekdays",
      time: "09:00",
      enabled: true,
    },
    {
      id: "meeting",
      name: t("botler.routine.meeting"),
      instructions: t("botler.routine.second"),
      repeat: "today",
      time: "13:30",
      enabled: true,
    },
  ]);
  const [active, setActive] = useState(true);
  const [draft, setDraft] = useState<Rule>();
  const [runs, setRuns] = useState<{ id: string; name: string }[]>([]);
  const [view, setView] = useState<"history" | "today">();
  const replace = (rule: Rule) =>
    setRules((old) =>
      old.some((r) => r.id === rule.id)
        ? old.map((r) => (r.id === rule.id ? rule : r))
        : [...old, rule],
    );
  const copy = (r: Rule) =>
    t(
      r.repeat === "today"
        ? "botler.agenda.today"
        : r.repeat === "daily"
          ? "botler.routine.daily"
          : "botler.routine.weekdays",
    );
  return (
    <section className={styles.content}>
      <div className={plan.between}>
        <h2>{t("botler.routines")}</h2>
        {!locked && (
          <Button
            onClick={() =>
              setDraft({
                id: crypto.randomUUID(),
                name: "",
                instructions: "",
                repeat: "weekdays",
                time: "09:00",
                enabled: true,
              })
            }
          >
            {t("routines.new")}
          </Button>
        )}
      </div>
      <div className={plan.box}>
        <div className={plan.between}>
          <strong>{t("routines.background")}</strong>
          <div className={styles.actions}>
            {t("botler.routine.auto")}
            <Switch
              label={t("botler.routine.auto")}
              checked={active}
              disabled={locked}
              onCheckedChange={setActive}
            />
          </div>
        </div>
        <small className={styles.note}>
          {t(locked ? "botler.routine.readOnly" : "botler.routine.demo")}
        </small>
        <div className={styles.actions}>
          {(["today", "history"] as const).map((v) => (
            <Button
              variant="secondary"
              key={v}
              aria-pressed={view === v}
              onClick={() => setView(view === v ? undefined : v)}
            >
              {t(`routines.${v}`)}
            </Button>
          ))}
        </div>
        {view === "today" &&
          (active && rules.some((r) => r.enabled)
            ? rules
                .filter((r) => r.enabled)
                .sort((a, b) => a.time.localeCompare(b.time))
                .map((r) => (
                  <div key={r.id}>
                    {r.time} · {r.name}
                  </div>
                ))
            : t("routines.none"))}
        {view === "history" &&
          (runs.length
            ? runs.map((run) => (
                <div key={run.id}>
                  {run.name} · {t("botler.routine.done")}
                </div>
              ))
            : t("routines.none"))}
      </div>
      {draft && !locked && (
        <form
          className={plan.box}
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft.name.trim() || !draft.instructions.trim()) return;
            replace(draft);
            setDraft(undefined);
          }}
        >
          <strong>
            {t(rules.some((r) => r.id === draft.id) ? "botler.routine.edit" : "routines.new")}
          </strong>
          <div className={plan.stack}>
            <label>
              {t("botler.routine.name")}
              <input
                name="name"
                required
                maxLength={50}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label>
              {t("botler.routine.instructions")}
              <textarea
                name="instructions"
                required
                maxLength={300}
                value={draft.instructions}
                onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
              />
            </label>
            <label>
              {t("botler.routine.repeat")}
              <select
                value={draft.repeat}
                onChange={(e) => setDraft({ ...draft, repeat: e.target.value as Rule["repeat"] })}
              >
                {(["daily", "weekdays", "today"] as const).map((repeat) => (
                  <option key={repeat} value={repeat}>
                    {copy({ ...draft, repeat })}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("botler.routine.time")}
              <input
                required
                type="time"
                value={draft.time}
                onChange={(e) => setDraft({ ...draft, time: e.target.value })}
              />
            </label>
            <div className={styles.actions}>
              <Button type="submit" disabled={!draft.name.trim() || !draft.instructions.trim()}>
                {t("botler.routine.saving")}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setDraft(undefined)}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        </form>
      )}
      <strong>{t("routines.tasks", { count: rules.length })}</strong>
      {rules.map((r) => (
        <article key={r.id} className={plan.box}>
          <div className={plan.between}>
            <strong>{r.name}</strong>
            <Switch
              label={r.name}
              checked={r.enabled}
              disabled={locked || !!draft}
              onCheckedChange={(enabled) => replace({ ...r, enabled })}
            />
          </div>
          <div>{r.instructions}</div>
          <div className={plan.between}>
            <small>
              {copy(r)} · {r.time}
            </small>
            {!locked && (
              <div className={styles.actions}>
                <Button variant="ghost" disabled={!!draft} onClick={() => setDraft(r)}>
                  {t("botler.routine.edit")}
                </Button>
                <Button
                  variant="secondary"
                  disabled={!active || !r.enabled || !!draft}
                  onClick={() => {
                    setRuns((old) =>
                      [{ id: crypto.randomUUID(), name: r.name }, ...old].slice(0, 30),
                    );
                    setView("history");
                  }}
                >
                  {t("botler.routine.test")}
                </Button>
              </div>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
