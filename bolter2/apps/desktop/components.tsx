import {
  AlertCircle,
  CalendarDays,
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
  kind,
  tools,
  move,
}: {
  move?: (offset: number) => void;
  kind: "files" | "settings" | "review" | "detail" | "analysis";
  tools?: ReactNode;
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
      className={kind}
      ref={ref}
      onKeyDown={(e) => {
        if (!move || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement)
          return;
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          move(e.key === "ArrowUp" ? -1 : 1);
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onPointerDown={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal">
        {kind !== "settings" && (
          <header>
            <h2>{title}</h2>
            <div className="spacer" />
            {tools}
            <button type="button" className="icon" aria-label={t.close} onClick={close}>
              <X />
            </button>
          </header>
        )}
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
        {value ? dueText(value, t) : full ? t.none : t.date}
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
