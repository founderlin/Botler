// Modern Shanghai time is UTC+8 throughout the year. Shift before using the UTC calendar fields.
export function nextShanghaiMorning(now: Date): string {
  const offset = 8 * 60 * 60 * 1000;
  const local = new Date(now.valueOf() + offset);
  local.setUTCHours(9, 0, 0, 0);
  while (local.valueOf() <= now.valueOf() + offset || [0, 6].includes(local.getUTCDay())) {
    local.setUTCDate(local.getUTCDate() + 1);
  }
  return new Date(local.valueOf() - offset).toISOString();
}
