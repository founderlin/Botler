import type { WorkDetail, WorkParams } from "@pibot/protocol";
import { useRpc, useSettings } from "@pibot/renderer-kit";
import { Button } from "@pibot/ui";
import { useEffect, useState } from "react";
import styles from "./workbench.module.css";

type Binding = WorkParams<"botler.work.route">["binding"];
export function ReminderRoute({
  detail,
  locked,
  save,
}: {
  detail: WorkDetail;
  locked: boolean;
  save(binding: Binding): void;
}) {
  const { peer } = useRpc();
  const { t, language } = useSettings();
  const { route, item, deliveries } = detail;
  const [targets, setTargets] = useState<{ id: string; label: string; connected: boolean }[]>([]);
  const [failed, setFailed] = useState(false);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!peer || !show) return;
    const controller = new AbortController();
    let version = 0;
    const load = () => {
      const current = ++version;
      void peer
        .call("botler.work.targets", {}, { signal: controller.signal })
        .then((result) => {
          if (!controller.signal.aborted && version === current) {
            setTargets(result.items);
            setFailed(false);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted && version === current) {
            setTargets([]);
            setFailed(true);
          }
        });
    };
    load();
    const off = peer.on("channels.changed", load);
    return () => {
      controller.abort();
      off();
    };
  }, [peer, show]);
  const bound = targets.find((t) => t.id === route?.target);
  const live = item.status !== "done" && item.status !== "paused";
  return (
    <details className={styles.finding} onToggle={(e) => setShow(e.currentTarget.open)}>
      <summary>
        {t("botler.delivery")} ·{" "}
        {t(route?.primary === "feishu" ? "botler.feishu" : "botler.desktop")}
      </summary>
      {route && (
        <p>
          {bound?.label ?? t("botler.bindingUnavailable")}{" "}
          {bound && !bound.connected && t("botler.disconnected")}
        </p>
      )}
      {live && route && bound && (
        <p>
          {t("botler.respond")}{" "}
          <code>
            {item.review
              ? language === "en"
                ? "release"
                : "确认放行"
              : language === "en"
                ? "done"
                : "确认完成"}{" "}
            {route.code}
          </code>
        </p>
      )}
      {!locked && live && <p className={styles.note}>{t("botler.scopeNotice")}</p>}
      {failed ? (
        <p role="alert">{t("botler.error")}</p>
      ) : (
        !targets.length && live && <p>{t("botler.pairFirst")}</p>
      )}
      {!locked && live && targets.length > 0 && (
        <form
          key={route?.code ?? "unbound"}
          className={styles.actions}
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const id = String(data.get("target"));
            if (targets.some((target) => target.id === id))
              save({
                target: id,
                primary: data.get("primary") === "feishu" ? "feishu" : "desktop",
              });
          }}
        >
          <select
            aria-label={t("botler.ownerDm")}
            name="target"
            defaultValue={bound?.id ?? ""}
            required
          >
            <option value="">{t("botler.ownerDm")}</option>
            {targets.map((target) => (
              <option key={target.id} value={target.id}>
                {target.label}
                {!target.connected ? " · " + t("botler.disconnected") : ""}
              </option>
            ))}
          </select>
          <select
            aria-label={t("botler.delivery")}
            name="primary"
            defaultValue={route?.primary ?? "desktop"}
          >
            <option value="desktop">{t("botler.desktop")}</option>
            <option value="feishu">{t("botler.feishu")}</option>
          </select>
          <Button type="submit">{t("botler.bind")}</Button>
        </form>
      )}
      {!locked && route && (
        <Button variant="ghost" onClick={() => save(null)}>
          {t("botler.unbind")}
        </Button>
      )}
      {deliveries.map((d) => (
        <p key={d.at + d.reason} className={styles.note}>
          {new Date(d.at).toLocaleString(language === "en" ? "en-US" : "zh-CN", {
            timeZone: "Asia/Shanghai",
          })}{" "}
          · {t(d.destination === "desktop" ? "botler.desktop" : "botler.feishu")} ·{" "}
          {t(`botler.delivery.${d.state}`)} {d.receipt && <code>{d.receipt}</code>}
        </p>
      ))}
    </details>
  );
}
