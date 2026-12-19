// Only an explicit refusal can unlock an attempted write without verifying an event.
export class CalendarRejected extends Error {}
export interface CalendarPort {
  owner: string;
  calendar: string;
  busy(day: string, signal: AbortSignal): Promise<{ start: number; end: number; id: string }[]>;
  inspect(
    id: string,
    marker: string,
    signal: AbortSignal,
  ): Promise<{ day: string; start: number; end: number } | null>;
  write(job: Intent, signal: AbortSignal): Promise<string>;
  find(job: Intent, signal: AbortSignal): Promise<string | null>;
}
export type Intent = {
  id: string;
  work_id: string;
  day: string;
  start_min: number;
  end_min: number;
  owner_key: string;
  calendar_id: string;
  marker: string;
  event_id: string | null;
};
export const midnight = (day: string) => Date.parse(day + "T00:00:00+08:00");
