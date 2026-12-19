import type { DatabaseSync } from "node:sqlite";

export interface OwnerPort {
  groups?(): import("@pibot/botler-contract").TeamGroup[];
  identity?(): Promise<
    { appId: string; appSecret: string; openId: string; account: string } | undefined
  >;
  active?(account: string): boolean;
  targets(): { id: string; label: string; connected: boolean }[];
  send(
    target: string,
    text: string,
    valid: () => boolean,
    signal: AbortSignal,
  ): Promise<string | null>;
}

// Created for each Brain instance. Channels owns identity resolution and transport.
export class OwnerRelay {
  teamScope?: () => string | null;
  team?: import("@pibot/botler-contract").TeamHandler;
  port?: OwnerPort;
  confirm?: (target: string, code: string, release: boolean) => boolean;
  connected?: () => void;
}

type Job = {
  rowid: number;
  work_id: string;
  token: string | null;
  work_version: number;
  target: string | null;
  destination: "desktop" | "feishu";
  reason: string;
  review_key: string | null;
};
export class ReminderQueue {
  private running = false;
  private requested = false;
  private stopped = false;
  private readonly lifetime = new AbortController();
  constructor(
    private db: DatabaseSync,
    private relay: OwnerRelay,
    private desktop: (text: string, id: string, signal: AbortSignal) => Promise<boolean>,
    private changed: (id: string) => void,
    private english: () => boolean,
    private warn: () => void,
  ) {
    // An interrupted send may have reached the network. Never replay an ambiguous receipt.
    db.prepare("UPDATE botler_outbox SET delivery='unknown' WHERE delivery='sending'").run();
  }
  idle() {
    return !this.running;
  }
  dispose() {
    this.stopped = true;
    this.lifetime.abort();
  }
  wake() {
    this.requested = true;
    if (!this.running && !this.stopped) void this.drain().catch(() => this.warn());
  }
  private async drain() {
    this.running = true;
    try {
      while (this.requested && !this.stopped) {
        this.requested = false;
        const rows = this.db
          .prepare(`SELECT o.rowid,o.work_id,o.token,o.work_version,o.destination,o.reason,r.target,w.review_key
          FROM botler_outbox o JOIN botler_work w ON o.work_id=w.id
          LEFT JOIN botler_route r ON r.work_id=o.work_id AND r.token=o.token
          WHERE o.delivery='queued' AND o.cleared_at IS NULL AND w.demo=0 AND w.version=o.work_version
          AND w.status NOT IN ('done','paused') ORDER BY o.at`)
          .all() as Job[];
        for (const job of rows) {
          if (this.stopped) return;
          const port = this.relay.port;
          if (
            job.destination === "feishu" &&
            !port?.targets().some((t) => t.id === job.target && t.connected)
          )
            continue;
          const claim = this.db
            .prepare(
              "UPDATE botler_outbox SET delivery='sending',attempted_at=? WHERE rowid=? AND delivery='queued' AND cleared_at IS NULL",
            )
            .run(new Date().toISOString(), job.rowid);
          if (!claim.changes) continue;
          const valid = () =>
            !this.stopped &&
            !!this.db
              .prepare(`SELECT 1 FROM botler_outbox o JOIN botler_work w ON w.id=o.work_id
            WHERE o.rowid=? AND o.delivery='sending' AND o.cleared_at IS NULL AND w.version=o.work_version AND w.status NOT IN ('paused','done')`)
              .get(job.rowid);
          const signal = AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(20000)]);
          let state = "unknown",
            receipt: string | null = null;
          try {
            const en = this.english(),
              deadline = job.reason === "deadline";
            const body = en
              ? deadline
                ? "Deadline reached. Review this item on desktop."
                : "Action due. Check the next step on desktop."
              : deadline
                ? "已到截止时间，请在桌面核对进度。"
                : "已到最迟行动时间，请在桌面确认下一步。";
            if (job.destination === "desktop") {
              state = (await this.desktop(body, job.work_id, signal)) ? "presented" : "failed";
            } else if (port && job.target && job.token) {
              const action = job.review_key
                ? en
                  ? "release"
                  : "确认放行"
                : en
                  ? "done"
                  : "确认完成";
              const code = job.token + "-" + job.work_version;
              const message =
                "Botler · " +
                body +
                "\n" +
                (en ? "Only if confirmed, reply with " : "本人确认后回复 ") +
                action +
                " " +
                code;
              receipt = await port.send(job.target, message, valid, signal);
              state = receipt ? "accepted" : valid() ? "failed" : "cancelled";
            }
          } catch {
            // A timeout cannot prove whether the platform accepted this message.
            state = "unknown";
          }
          if (this.stopped) return;
          this.db
            .prepare(
              "UPDATE botler_outbox SET delivery=?,receipt=? WHERE rowid=? AND delivery='sending'",
            )
            .run(state, receipt, job.rowid);
          this.changed(job.work_id);
        }
      }
    } finally {
      this.running = false;
    }
  }
}
