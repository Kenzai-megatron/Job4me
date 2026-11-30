// The sending window (ADR 0024): working days, from 8 to 18, Brussels time by default. A mail
// approved outside it, or whose cancellation delay ends outside it, leaves at the next opening.

import { localTime as localOf } from '@job4me/plans';

export interface SendWindow {
  /** ISO weekdays: 1 is Monday, 7 is Sunday. */
  days: readonly number[];
  /** Opening and closing hours, local time: from startHour:00 to endHour:00. */
  startHour: number;
  endHour: number;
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
