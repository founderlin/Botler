import type { PlanDay, WorkWindow } from "@pibot/protocol";
import { useSettings } from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { useState } from "react";
import styles from "./plan.module.css";
import shared from "./workbench.module.css";

export const time = (m: number) =>
  [Math.floor(m / 60), m % 60].map((n) => String(n).padStart(2, "0")).join(":");
export const span = (r: { start: number; end: number }) => time(r.start) + "–" + time(r.end);
const row = (w: WorkWindow) => ({ ...w, key: crypto.randomUUID() });
export function Availability({
  day,
  save,
  close,
  working,
}: {
  day: PlanDay;
  save: (windows: WorkWindow[]) => void;
  close: () => void;
  working: boolean;
}) {
  const { t } = useSettings();
  const [rows, setRows] = useState(() => day.windows.map(row));
  const invalid = rows.some((w) => w.start < 0 || w.start >= w.end || w.end > 1440);
  return (
    <div className={styles.stack}>
      {rows.map((w) => {
        const set = (change: Partial<WorkWindow>) =>
          setRows((old) => old.map((x) => (x.key === w.key ? { ...x, ...change } : x)));
        return (
          <div key={w.key} className={styles.interval}>
            <select
              aria-label={t("botler.agenda.windows")}
              value={Number(w.busy)}
              onChange={(e) => set({ busy: e.target.value === "1" })}
            >
              <option value={0}>{t("botler.agenda.free")}</option>
              <option value={1}>{t("botler.agenda.busy")}</option>
            </select>
            {(["start", "end"] as const).map((k) => (
              <input
                type="time"
                key={k}
                aria-label={t(`botler.agenda.${k}`)}
                value={w[k] < 0 ? "" : time(w[k] === 1440 ? 0 : w[k])}
                onChange={(e) => {
                  const n = e.target.valueAsNumber / 60000;
                  set({ [k]: Number.isNaN(n) ? -1 : k === "end" && n === 0 ? 1440 : n });
                }}
              />
            ))}
            <button
              type="button"
              className={styles.icon}
              aria-label={t("botler.agenda.remove")}
              onClick={() => setRows(rows.filter((x) => x.key !== w.key))}
            >
              ×
            </button>
          </div>
        );
      })}
      {invalid && <small role="alert">{t("botler.agenda.status.invalid")}</small>}
      <div className={shared.actions}>
        <Button
          variant="ghost"
          disabled={rows.length >= 48}
          onClick={() => setRows((old) => [...old, row({ start: 540, end: 600, busy: false })])}
        >
          {t("botler.agenda.new")}
        </Button>
        <Button
          disabled={working || invalid}
          onClick={() => save(rows.map(({ start, end, busy }) => ({ start, end, busy })))}
        >
          {t("botler.agenda.save")}
        </Button>
        <Button variant="ghost" onClick={close}>
          {t("common.cancel")}
        </Button>
      </div>
    </div>
  );
}
