// The sending window (ADR 0024): working days, from 8 to 18, Brussels time by default. A mail
// approved outside it, or whose cancellation delay ends outside it, leaves at the next opening.

export interface SendWindow {
  /** ISO weekdays: 1 is Monday, 7 is Sunday. */
  days: readonly number[];
  /** Opening and closing hours, local time: from startHour:00 to endHour:00. */
  startHour: number;
  endHour: number;
}

interface Local {
  weekday: number;
  hour: number;
  minute: number;
}

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

function localOf(date: Date, timeZone: string): Local {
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

export function inWindow(date: Date, window: SendWindow, timeZone = 'Europe/Brussels'): boolean {
  const local = localOf(date, timeZone);
  return (
    window.days.includes(local.weekday) &&
    local.hour >= window.startHour &&
    local.hour < window.endHour
  );
}

/**
 * The first moment at or after `from` inside the window, to the minute. It walks the hours, so
 * daylight saving time changes need no special case; a window without any day returns null.
 */
export function nextInWindow(
  from: Date,
  window: SendWindow,
  timeZone = 'Europe/Brussels',
): Date | null {
  if (window.days.length === 0 || window.startHour >= window.endHour) return null;
  if (inWindow(from, window, timeZone)) return from;
  // Next whole hour, then hour by hour: at most 8 days of hours.
  const start = new Date(from);
  start.setUTCMinutes(0, 0, 0);
  for (let hours = 1; hours <= 8 * 24; hours += 1) {
    const candidate = new Date(start.getTime() + hours * 3_600_000);
    // A time zone offset that is not a whole hour would land mid-hour: align on the local hour.
    const local = localOf(candidate, timeZone);
    const aligned = new Date(candidate.getTime() - local.minute * 60_000);
    if (aligned.getTime() >= from.getTime() && inWindow(aligned, window, timeZone)) return aligned;
  }
  return null;
}

/**
 * The start of the quota's week: Monday 00:00, Brussels time (specification, section 8). It walks
 * back hour by hour from the current local hour, so a change of time needs no special case.
 */
export function weekStart(now: Date, timeZone = 'Europe/Brussels'): Date {
  const local = localOf(now, timeZone);
  let hour = new Date(now.getTime() - local.minute * 60_000);
  hour.setUTCSeconds(0, 0);
  for (let steps = 0; steps <= 8 * 24; steps += 1) {
    const at = localOf(hour, timeZone);
    if (at.weekday === 1 && at.hour === 0) return hour;
    hour = new Date(hour.getTime() - 3_600_000);
  }
  return hour;
}

/**
 * The moment `days` working days (Monday to Friday, Brussels time) after `from`: when a follow-up
 * is proposed (ADR 0025). Public holidays are not known: they count as working days.
 */
export function addWorkingDays(from: Date, days: number, timeZone = 'Europe/Brussels'): Date {
  let at = from;
  for (let counted = 0; counted < days;) {
    at = new Date(at.getTime() + 86_400_000);
    if (localOf(at, timeZone).weekday <= 5) counted += 1;
  }
  return at;
}
