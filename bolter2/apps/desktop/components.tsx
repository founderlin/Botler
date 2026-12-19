import {
  AlertCircle,
  CalendarDays,
  Check,
  ChevronDown,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CirclePlay,
  Clock3,
  Send,
  UserRound,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { en, zh } from "../../packages/i18n/index.ts";
import type { Member, Request, Snapshot, Status } from "../../packages/protocol/index.ts";
import { connected } from "./site.ts";

export type Text = typeof zh;
export type Run = (req: Request) => Promise<boolean>;
export function copy(language: Snapshot["language"]) {
  return language === "zh" ? zh : en;
}
export function Modal({
  title,
  close,
  children,
  t,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  t: Text;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = ref.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onPointerDown={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal">
        <header>
          <h2>{title}</h2>
          <button type="button" className="icon" aria-label={t.close} onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function StateIcon({ status }: { status: Status }) {
  const Icon =
    {
      pending: CircleDashed,
      notified: Send,
      claimed: CircleDot,
      active: CirclePlay,
      blocked: AlertCircle,
      review: Clock3,
      done: CircleCheck,
    }[status] ?? Circle;
  return <Icon className={`status ${status}`} size={18} strokeWidth={1.8} />;
}
export function Person({
  people,
  value,
  change,
  t,
  full = false,
}: {
  people: Member[];
  value: string;
  change: (value: string) => void;
  t: Text;
  full?: boolean;
}) {
  const chosen = people.find((person) => person.id === value);
  function label(person: Member) {
    return people.filter((v) => v.name === person.name).length > 1
      ? `${person.name} · ${person.id.slice(-5)}`
      : person.name;
  }
  return (
    <label className={full ? "input-control" : "tool"}>
      <UserRound size={15} />
      <span>{chosen ? label(chosen) : t.choose}</span>
      <ChevronDown size={13} />
      <select aria-label={t.assign} value={value} onChange={(e) => change(e.target.value)}>
        <option value="" disabled>
          {t.choose}
        </option>
        {people.map((m) => (
          <option key={m.id} value={m.id}>
            {label(m)}
          </option>
        ))}
      </select>
    </label>
  );
}
export function DateField({
  value,
  change,
  t,
  full = false,
}: {
  value: string;
  change: (value: string) => void;
  t: Text;
  full?: boolean;
}) {
  return (
    <div className="date">
      <label className={full ? "input-control" : "tool"}>
        <CalendarDays size={15} />
        {value || (full ? t.none : t.date)}
        <input
          aria-label={t.when}
          type="date"
          value={value}
          onClick={(e) => {
            e.currentTarget.showPicker();
          }}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      {value && (
        <button type="button" className="clear-date icon" aria-label={t.none} onClick={() => change("")}>
          <X size={14} />
        </button>
      )}
    </div>
  );
}
export function day(now = Date.now()) {
  return new Date(now + 28800000).toISOString().slice(0, 10);
}
export function dueText(value: string, t: Text) {
  if (value === day()) return t.today;
  if (value === day(Date.now() + 86400000)) return t.tomorrow;
  return (value < day() ? `${t.overdue} ` : "") + value.slice(5).replace("-", "/");
}
export function Settings({
  data,
  run,
  busy,
  connect,
}: {
  data: Snapshot;
  run: Run;
  busy: boolean;
  connect: () => void;
}) {
  const t = copy(data.language);
  const { project, connection } = data;
  const appId = useRef<HTMLInputElement>(null);
  const unlink = useRef<HTMLDetailsElement>(null);
  if (!connected())
    return (
      <div className="settings">
        <section>
          <p>{t.browserHint}</p>
          <button type="button" className="primary" disabled={busy} onClick={connect}>
            {busy ? t.allow : t.connectLocal}
          </button>
        </section>
        <p>Bolter {data.version}</p>
      </div>
    );
  return (
    <div className="settings">
      <section>
        <div className="line">
          <strong>{t.linked}</strong>
          <span className="hint">
            <i className={`dot ${connection}`} />
            {t[connection]}
          </span>
        </div>
        {data.demo ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run({ op: "connect", appId: appId.current?.value.trim() ?? "" });
            }}
          >
            <p>{t.setup}</p>
            <input
              ref={appId}
              aria-label={t.app}
              placeholder="App ID · cli_…"
              required
              pattern="cli_[a-zA-Z0-9]{6,80}"
              autoComplete="off"
            />
            <div className="actions">
              <button className="primary" disabled={busy} type="submit">
                {t.paste}
              </button>
            </div>
          </form>
        ) : (
          <>
            <p>{data.appId}</p>
            {connection === "failed" ? (
              <button type="button" className="soft" onClick={() => run({ op: "sync" })}>
                {t.continue}
              </button>
            ) : !project.owner ? (
              <>
                <p>{t.pin}</p>
                {data.pin ? (
                  <>
                    <code>绑定 {data.pin}</code>
                    <p>{t.pinHint}</p>
                  </>
                ) : null}
                <button type="button" className="soft" onClick={() => run({ op: "pair" })}>
                  {t.pair}
                </button>
              </>
            ) : !project.group ? (
              <p>{t.selectGroup}</p>
            ) : (
              <div className="line">
                <span>
                  {project.name} · {project.members.length}
                </span>
                <button type="button" className="soft" onClick={() => run({ op: "sync" })}>
                  {t.sync}
                </button>
              </div>
            )}
            <details ref={unlink}>
              <summary>{t.unlink}</summary>
              <p>{t.confirmUnlink}</p>
              <button className="danger" type="button" onClick={() => run({ op: "unlink" })}>
                {t.unlink}
              </button>
            </details>
          </>
        )}
      </section>
      <section>
        <div className="line">
          <strong>Codex</strong>
          <span className="hint">{data.account ?? t.off}</span>
        </div>
        <p>{t.privacy}</p>
        {data.account ? (
          <>
            <label className="line">
              {t.model}
              <select
                value={data.model}
                disabled={busy}
                onChange={(e) => run({ op: "model", name: e.target.value, limit: data.limit })}
              >
                {data.models.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label className="line">
              {t.limit}
              <input
                type="number"
                min={1}
                max={50}
                defaultValue={data.limit}
                onBlur={(e) => {
                  if (e.target.valueAsNumber !== data.limit)
                    void run({ op: "model", name: data.model, limit: e.target.valueAsNumber });
                }}
              />
            </label>
            <div className="line">
              <span className="hint">
                {t.used} · {data.used} / {data.limit}
              </span>
              <button type="button" className="soft" onClick={() => run({ op: "logout" })}>
                {t.logout}
              </button>
            </div>
          </>
        ) : (
          <div className="actions">
            <button type="button" className="soft" onClick={() => run({ op: "login" })} disabled={busy}>
              {t.login}
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => run({ op: "localLogin" })}
              disabled={busy}
            >
              {t.localLogin}
            </button>
          </div>
        )}
      </section>
      <div className="line hint">
        <span>Bolter {data.version}</span>
        <span>
          <Check size={13} />
          {t.sqlite}
        </span>
      </div>
    </div>
  );
}
