import type { PlanEntry, WorkWindow } from "@pibot/botler-contract";

export type Range = { start: number; end: number };
export type Task = {
  id: string;
  version: number;
  status: string;
  minutes: number;
  deadline: string | null;
  latestAction: string | null;
  snooze: string | null;
  block: PlanEntry["block"];
  pending: PlanEntry["pending"];
};

import { midnight } from "@pibot/botler-contract";

export { midnight } from "@pibot/botler-contract";

const overlaps = (a: Range, b: Range) => a.start < b.end && a.end > b.start;

export function union(ranges: Range[]): Range[] {
  const result: Range[] = [];
  for (const { start, end } of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = result.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else result.push({ start, end });
  }
  return result;
}

function exclude(slots: Range[], busy: Range) {
  return slots.flatMap((s) => {
    if (!overlaps(s, busy)) return [s];
    const parts: Range[] = [];
    if (s.start < busy.start) parts.push({ start: s.start, end: busy.start });
    if (busy.end < s.end) parts.push({ start: busy.end, end: s.end });
    return parts;
  });
}

// Work in Shanghai wall-clock minutes. Manual windows already exclude personal buffers.
// Commitments are immutable inputs: a conflict can produce a replacement proposal only.
export function allocate(
  day: string,
  now: number,
  windows: WorkWindow[],
  external: Range[],
  tasks: Task[],
  occupied: Range[],
  calendar = false,
) {
  const base = midnight(day);
  const minute = (iso: string | null) =>
    iso ? Math.floor((Date.parse(iso) - base) / 60000) : Infinity;
  const clock = Math.max(0, Math.ceil((now - base) / 60000));
  const free = union(windows.filter((w) => !w.busy));
  const busy = union([...windows.filter((w) => w.busy), ...external]);
  const valid = busy.reduce(exclude, free);
  let slots = union(occupied).reduce(exclude, valid);
  const rank = (t: Task) => Math.min(minute(t.deadline), minute(t.latestAction)) - t.minutes;
  const entries: PlanEntry[] = [];
  for (const t of [...tasks].sort(
    (a, b) =>
      rank(a) - rank(b) || minute(a.deadline) - minute(b.deadline) || a.id.localeCompare(b.id),
  )) {
    const { id, minutes, block, pending } = t;
    const entry: PlanEntry = {
      id,
      minutes,
      block,
      pending,
      latest: null,
      proposed: null,
      reason: "ready",
    };
    entries.push(entry);
    const same = block?.day === day;
    const deadline = minute(t.deadline);
    const start = Math.max(clock, t.snooze ? Math.ceil((Date.parse(t.snooze) - base) / 60000) : 0);
    if (pending) entry.reason = "unknown";
    else if (t.status === "done" || t.status === "paused") entry.reason = "closed";
    else if (t.status === "waiting") entry.reason = "waiting";
    else if (
      block &&
      (!same ||
        (block.end - block.start === minutes &&
          block.end <= deadline &&
          valid.some((w) => w.start <= block.start && w.end >= block.end)))
    ) {
      // A local reservation stays intact until the owner explicitly confirms its publication.
      if (calendar && same && block.mode === "manual" && block.start >= start) {
        entry.reason = "transfer";
        entry.proposed = { start: block.start, end: block.end };
      } else entry.reason = "booked";
    } else if (!free.length) entry.reason = "missing";
    else if (deadline <= clock || clock >= 1440) entry.reason = "past";
    else {
      const choices = slots
        .map((s) => ({ start: Math.max(s.start, start), end: Math.min(s.end, deadline) }))
        .filter((s) => s.end - s.start >= minutes);
      const choice = (same && choices.find((s) => s.start >= block.end)) || choices[0];
      if (!choice) entry.reason = "short";
      else {
        entry.reason = block ? "conflict" : "ready";
        entry.latest = (choices.at(-1)?.end ?? choice.end) - minutes;
        entry.proposed = { start: choice.start, end: choice.start + minutes };
        slots = exclude(slots, entry.proposed);
      }
    }
  }
  return { entries, busy };
}
