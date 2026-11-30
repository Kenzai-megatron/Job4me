import { describe, expect, it } from 'vitest';
import { dayStart, localTime, monthStart, nextWeekStart, weekStart } from './index';

describe('the week of the quotas', () => {
  it('starts on Monday at midnight, Brussels time', () => {
    // Wednesday 2 December 2026, 15:20 in Brussels: Monday 30 November, 00:00 (UTC+1).
    expect(weekStart(new Date('2026-12-02T14:20:00Z')).toISOString()).toBe(
      '2026-11-29T23:00:00.000Z',
    );
    // Monday at 00:30 is already the new week.
    expect(weekStart(new Date('2026-11-29T23:30:00Z')).toISOString()).toBe(
      '2026-11-29T23:00:00.000Z',
    );
    // Sunday 28 March 2027, after the change to summer time: Monday 22 March, 00:00 (UTC+1).
    expect(weekStart(new Date('2027-03-28T12:00:00Z')).toISOString()).toBe(
      '2027-03-21T23:00:00.000Z',
    );
  });

  it('starts again on the next Monday, across a change of time', () => {
    expect(nextWeekStart(new Date('2026-12-02T14:20:00Z')).toISOString()).toBe(
      '2026-12-06T23:00:00.000Z',
    );
    // Sunday 23:59 belongs to the week that ends an instant later.
    expect(nextWeekStart(new Date('2026-12-06T22:59:00Z')).toISOString()).toBe(
      '2026-12-06T23:00:00.000Z',
    );
    // A week of 167 hours (summer time on 28 March 2027): Monday 29 March, 00:00 is 22:00 UTC.
    expect(nextWeekStart(new Date('2027-03-24T12:00:00Z')).toISOString()).toBe(
      '2027-03-28T22:00:00.000Z',
    );
    // A week of 169 hours (winter time on 25 October 2026): Monday 26 October, 00:00 is 23:00 UTC.
    expect(nextWeekStart(new Date('2026-10-21T12:00:00Z')).toISOString()).toBe(
      '2026-10-25T23:00:00.000Z',
    );
  });

  it('reads the local weekday and hour', () => {
    expect(localTime(new Date('2026-11-30T08:15:00Z'), 'Europe/Brussels')).toEqual({
      weekday: 1,
      hour: 9,
      minute: 15,
    });
  });

  it('starts the month of the global cap on the first, at midnight, Brussels time', () => {
    // 30 November 2026, winter time: 1 November, 00:00 (UTC+1).
    expect(monthStart(new Date('2026-11-30T12:00:00Z')).toISOString()).toBe(
      '2026-10-31T23:00:00.000Z',
    );
    // 15 October 2026, summer time: 1 October, 00:00 (UTC+2).
    expect(monthStart(new Date('2026-10-15T12:00:00Z')).toISOString()).toBe(
      '2026-09-30T22:00:00.000Z',
    );
    // 30 November at 23:30 UTC is already 1 December in Brussels.
    expect(monthStart(new Date('2026-11-30T23:30:00Z')).toISOString()).toBe(
      '2026-11-30T23:00:00.000Z',
    );
  });

  it('starts the day of the coach at midnight, Brussels time', () => {
    expect(dayStart(new Date('2026-11-30T12:00:00Z')).toISOString()).toBe(
      '2026-11-29T23:00:00.000Z',
    );
    // 23:30 UTC is already the next day in Brussels.
    expect(dayStart(new Date('2026-11-30T23:30:00Z')).toISOString()).toBe(
      '2026-11-30T23:00:00.000Z',
    );
    // Summer time: midnight is 22:00 UTC.
    expect(dayStart(new Date('2026-07-01T09:00:00Z')).toISOString()).toBe(
      '2026-06-30T22:00:00.000Z',
    );
  });
});
