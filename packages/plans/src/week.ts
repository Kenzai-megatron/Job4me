// The week of the quotas and of the AI caps (ADR 0026): from Monday 00:00 to the next Monday
// 00:00, Brussels time by default (specification, section 8).

export interface LocalTime {
  /** ISO weekday: 1 is Monday, 7 is Sunday. */
  weekday: number;
  hour: number;
  minute: number;
}

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
const HOUR_MS = 3_600_000;

/** The weekday, hour and minute of a moment in a time zone. */
export function localTime(date: Date, timeZone: string): LocalTime {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return {
    weekday: WEEKDAYS[part('weekday')] ?? 1,
    hour: Number(part('hour')),
    minute: Number(part('minute')),
  };
}

/**
 * The start of the week of `now`: Monday 00:00 in the time zone. It walks back hour by hour from
 * the current local hour, so a change of time needs no special case.
 */
export function weekStart(now: Date, timeZone = 'Europe/Brussels'): Date {
  const local = localTime(now, timeZone);
  let hour = new Date(now.getTime() - local.minute * 60_000);
  hour.setUTCSeconds(0, 0);
  for (let steps = 0; steps <= 8 * 24; steps += 1) {
    const at = localTime(hour, timeZone);
    if (at.weekday === 1 && at.hour === 0) return hour;
    hour = new Date(hour.getTime() - HOUR_MS);
  }
  return hour;
}

/**
 * The next Monday 00:00: when the quotas start again. A week holds 167 to 169 hours around a
 * change of time; two hours past the seventh day always land in the next week.
 */
export function nextWeekStart(now: Date, timeZone = 'Europe/Brussels'): Date {
  return weekStart(new Date(weekStart(now, timeZone).getTime() + (7 * 24 + 2) * HOUR_MS), timeZone);
}
