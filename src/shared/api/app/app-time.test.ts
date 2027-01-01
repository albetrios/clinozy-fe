import { afterEach, describe, expect, it } from 'vitest';

import {
  addCivilDays,
  addCivilMonths,
  appClockTime,
  appInstant,
  appToday,
  civilDateOf,
  civilDayOffset,
  civilDayReading,
  civilMonthStart,
  civilWeekday,
  civilYearsBetween,
  clockMinutes,
  clockOfMinutes,
  exportedMoment,
  localDateOf,
  workingDaysPattern,
} from './app-time.ts';
import { APP_TIME_ZONE, getAppTimeZone, setAppTimeZone } from './app-time-zone.ts';

describe('clinic clock (Asia/Kolkata)', () => {
  it("reads today's clinic date, not the UTC one", () => {
    // 20:00 UTC on 2 Oct is 01:30 on 3 Oct in the clinic.
    expect(appToday(new Date('2026-10-02T20:00:00Z'))).toBe('2026-10-03');
    expect(appToday(new Date('2026-10-03T10:00:00Z'))).toBe('2026-10-03');
  });

  it('turns a clinic-local date and time into the UTC instant', () => {
    expect(appInstant('2026-10-03', '10:20')).toBe('2026-10-03T04:50:00.000Z');
    expect(appInstant('2026-10-03', '00:15')).toBe('2026-10-02T18:45:00.000Z');
  });

  it('turns a time around a clock change into one real instant, as the browser does', () => {
    const newYork = (date: string, time: string) =>
      appInstant(date, time, 'America/New_York');
    // 8 March 2026: 02:00 jumps to 03:00. 1 November 2026: 02:00 falls back to 01:00.
    expect(newYork('2026-03-08', '01:30')).toBe('2026-03-08T06:30:00.000Z');
    expect(newYork('2026-03-08', '02:30')).toBe('2026-03-08T07:30:00.000Z');
    expect(newYork('2026-03-08', '03:00')).toBe('2026-03-08T07:00:00.000Z');
    expect(newYork('2026-11-01', '01:30')).toBe('2026-11-01T05:30:00.000Z');
    expect(newYork('2026-11-01', '02:00')).toBe('2026-11-01T07:00:00.000Z');
    // The far ends of the map, on an ordinary day.
    expect(appInstant('2026-12-28', '18:00', 'Pacific/Kiritimati')).toBe(
      '2026-12-28T04:00:00.000Z',
    );
    expect(appInstant('2026-12-28', '18:00', 'Pacific/Pago_Pago')).toBe(
      '2026-12-29T05:00:00.000Z',
    );
  });

  it('reads the clinic-local clock time of an instant', () => {
    expect(appClockTime(new Date('2026-10-03T04:50:00Z'))).toBe('10:20');
  });

  it('turns a clock time into minutes after midnight and back', () => {
    expect(clockMinutes('00:00')).toBe(0);
    expect(clockMinutes('10:30')).toBe(630);
    expect(clockMinutes('23:45')).toBe(1425);
    expect(clockOfMinutes(630)).toBe('10:30');
    expect(clockOfMinutes(5)).toBe('00:05');
    expect(clockOfMinutes(clockMinutes('19:15'))).toBe('19:15');
  });

  it('does calendar arithmetic across month and year ends', () => {
    expect(addCivilDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addCivilDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addCivilDays('2026-10-03', 0)).toBe('2026-10-03');
  });

  it('moves by calendar months, held to the last day of a shorter month', () => {
    expect(addCivilMonths('2026-09-28', 1)).toBe('2026-10-28');
    expect(addCivilMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addCivilMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addCivilMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addCivilMonths('2026-10-31', -1)).toBe('2026-09-30');
  });

  it('names the first day of a date’s month', () => {
    expect(civilMonthStart('2026-10-17')).toBe('2026-10-01');
    expect(civilMonthStart('2026-10-01')).toBe('2026-10-01');
  });

  it('counts whole days between civil dates, across months and years', () => {
    expect(civilDayOffset('2026-10-03', '2026-10-04')).toBe(1);
    expect(civilDayOffset('2026-10-03', '2026-09-30')).toBe(-3);
    expect(civilDayOffset('2026-12-31', '2027-01-01')).toBe(1);
    expect(civilDayOffset('2026-03-28', '2026-03-30')).toBe(2);
  });

  it('round-trips a civil date through a local-midnight Date', () => {
    const date = localDateOf('2026-02-28');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(1);
    expect(date.getDate()).toBe(28);
    expect(civilDateOf(date)).toBe('2026-02-28');
  });

  it('reads a calendar date as that local day', () => {
    const day = localDateOf('2026-09-24');
    expect([day.getFullYear(), day.getMonth(), day.getDate(), day.getHours()]).toEqual([
      2026, 8, 24, 0,
    ]);
  });

  it('counts whole years between calendar dates, as an age', () => {
    expect(civilYearsBetween('1997-03-14', '2026-09-17')).toBe(29);
    expect(civilYearsBetween('1997-09-17', '2026-09-17')).toBe(29);
    expect(civilYearsBetween('1997-09-18', '2026-09-17')).toBe(28);
    expect(civilYearsBetween('1997-10-01', '2026-09-30')).toBe(28);
  });

  it('reads the weekday of a calendar date, whatever the viewer’s zone', () => {
    expect(civilWeekday('2026-10-25')).toBe('sun');
    expect(civilWeekday('2026-10-26')).toBe('mon');
    expect(civilWeekday('2026-10-31')).toBe('sat');
    expect(civilWeekday('2028-02-29')).toBe('tue');
  });
});

describe('civilDayReading (the one time rule)', () => {
  const today = '2026-10-05';
  it.each([
    ['2026-10-05', 'today'],
    ['2026-10-04', 'yesterday'],
    ['2026-10-03', 'thisWeek'],
    ['2026-09-29', 'thisWeek'],
    ['2026-09-28', 'earlier'],
    ['2025-10-05', 'earlier'],
    ['2026-10-06', 'tomorrow'],
    ['2026-10-07', 'ahead'],
    ['2027-01-04', 'ahead'],
  ] as const)('reads %s as %s', (date, reading) => {
    expect(civilDayReading(today, date)).toBe(reading);
  });

  it('counts back across a month and a year end', () => {
    expect(civilDayReading('2027-01-02', '2026-12-31')).toBe('thisWeek');
    expect(civilDayReading('2027-01-01', '2026-12-31')).toBe('yesterday');
    expect(civilDayReading('2026-12-31', '2027-01-01')).toBe('tomorrow');
  });
});

describe('workingDaysPattern (usRange, H:3608)', () => {
  it('reads all seven days as every day', () => {
    expect(workingDaysPattern(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'])).toEqual(
      { kind: 'everyDay' },
    );
  });

  it('reads two or more days in a row as a run, in week order', () => {
    expect(workingDaysPattern(['sat', 'mon', 'tue', 'wed', 'thu', 'fri'])).toEqual({
      kind: 'run',
      from: 'mon',
      to: 'sat',
    });
    expect(workingDaysPattern(['tue', 'wed'])).toEqual({
      kind: 'run',
      from: 'tue',
      to: 'wed',
    });
  });

  it('lists the days when they are not one run, and one day alone', () => {
    expect(workingDaysPattern(['fri', 'mon', 'wed'])).toEqual({
      kind: 'list',
      days: ['mon', 'wed', 'fri'],
    });
    expect(workingDaysPattern(['thu'])).toEqual({ kind: 'list', days: ['thu'] });
  });

  it('reads no days as none', () => {
    expect(workingDaysPattern([])).toEqual({ kind: 'none' });
  });
});

describe('exportedMoment', () => {
  it('writes the clinic’s day and time, midnight and all, and nothing without one', () => {
    expect(exportedMoment('2026-12-29T13:00:00.000Z')).toBe('2026-12-29 18:30');
    // The clinic's midnight is still the day before in UTC.
    expect(exportedMoment('2026-12-31T18:30:00.000Z')).toBe('2027-01-01 00:00');
    expect(exportedMoment(null)).toBeNull();
  });
});

describe("the clinic's own timezone (Settings › Clinic › Timezone)", () => {
  // 09:59 UTC: 13:59 in Dubai, 15:29 in India.
  const at = new Date('2026-10-03T09:59:00Z');
  /** The appointment form's passed check: a start at or before now cannot be booked. */
  const hasPassed = (date: string, time: string) =>
    Date.parse(appInstant(date, time)) <= at.getTime();
  const laptopZone = process.env.TZ;

  afterEach(() => {
    setAppTimeZone(APP_TIME_ZONE);
    if (laptopZone === undefined) delete process.env.TZ;
    else process.env.TZ = laptopZone;
  });

  it('reads India time when no clinic zone is known — India clinics see no change', () => {
    expect(getAppTimeZone()).toBe('Asia/Kolkata');
    expect(appToday(at)).toBe('2026-10-03');
    expect(appClockTime(at)).toBe('15:29');
    expect(hasPassed('2026-10-03', '14:15')).toBe(true);
  });

  it('reads now, today and passed times in the clinic zone once it is set', () => {
    expect(setAppTimeZone('Asia/Dubai')).toBe(true);
    expect(getAppTimeZone()).toBe('Asia/Dubai');
    expect(appClockTime(at)).toBe('13:59');
    expect(appToday(new Date('2026-10-03T20:30:00Z'))).toBe('2026-10-04');
    expect(appInstant('2026-10-03', '14:15')).toBe('2026-10-03T10:15:00.000Z');
    // In the future in Dubai, though long past in India: it can be booked.
    expect(hasPassed('2026-10-03', '14:15')).toBe(false);
    expect(hasPassed('2026-10-03', '13:45')).toBe(true);
    // A zone the caller names still wins over the clinic's.
    expect(appClockTime(at, 'Asia/Kolkata')).toBe('15:29');
  });

  it('ignores a zone that is not a real one', () => {
    setAppTimeZone('Asia/Dubai');
    expect(setAppTimeZone('Mars/Olympus_Mons')).toBe(false);
    expect(setAppTimeZone('')).toBe(false);
    expect(getAppTimeZone()).toBe('Asia/Dubai');
  });

  it('keeps clinic time whatever zone the laptop is in', () => {
    setAppTimeZone('Asia/Dubai');
    process.env.TZ = 'America/New_York';
    expect(appClockTime(at)).toBe('13:59');
    expect(appToday(at)).toBe('2026-10-03');
    expect(hasPassed('2026-10-03', '14:15')).toBe(false);
  });
});
