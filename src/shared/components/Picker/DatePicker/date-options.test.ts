import { describe, expect, it } from 'vitest';

import {
  buildDateOptions,
  dateOption,
  type DateOptionFormat,
  ENGLISH_MONTH_NAMES,
  parseRelativeDate,
  parseTypedDate,
  type TypedDateLocale,
  withinRange,
} from './date-options.ts';

const TODAY = '2026-10-03';

const FORMAT: DateOptionFormat = {
  today: 'Today',
  tomorrow: 'Tomorrow',
  yesterday: 'Yesterday',
  comingUp: 'Coming up',
  relative: (relative, day) => `${relative} · ${day}`,
  day: (date, withYear) => `${date}${withYear ? ' (year)' : ''}`,
  month: (date) => `month ${date.slice(0, 7)}`,
};

const DAY_FIRST: TypedDateLocale = { months: ENGLISH_MONTH_NAMES, dayFirst: true };
const MONTH_FIRST: TypedDateLocale = { months: ENGLISH_MONTH_NAMES, dayFirst: false };

describe('civil date helpers', () => {
  it('checks the optional min / max inclusively', () => {
    expect(withinRange('2026-10-03', { min: '2026-10-03', max: '2026-10-03' })).toBe(
      true,
    );
    expect(withinRange('2026-10-02', { min: '2026-10-03' })).toBe(false);
    expect(withinRange('2026-10-04', { max: '2026-10-03' })).toBe(false);
    expect(withinRange('2026-10-04', {})).toBe(true);
  });
});

describe('dateOption', () => {
  it('words today, tomorrow and yesterday, and groups and tones each date', () => {
    expect(dateOption(TODAY, TODAY, FORMAT)).toMatchObject({
      key: TODAY,
      label: 'Today · 2026-10-03',
      group: 'Today',
      tone: 'sage',
      keywords: [TODAY],
      data: TODAY,
    });
    expect(dateOption('2026-10-04', TODAY, FORMAT)).toMatchObject({
      label: 'Tomorrow · 2026-10-04',
      group: 'Coming up',
      tone: 'sky',
    });
    expect(dateOption('2026-10-02', TODAY, FORMAT)).toMatchObject({
      label: 'Yesterday · 2026-10-02',
      group: 'month 2026-10',
      tone: 'stone',
    });
    expect(dateOption('2026-09-12', TODAY, FORMAT)).toMatchObject({
      label: '2026-09-12',
      group: 'month 2026-09',
    });
  });

  it('adds the year outside this year', () => {
    expect(dateOption('2027-01-05', TODAY, FORMAT).label).toBe('2027-01-05 (year)');
  });
});

describe('buildDateOptions', () => {
  it('lists today, the next 60 days, then the past 120 newest first (H:4453)', () => {
    const options = buildDateOptions({ today: TODAY }, FORMAT);
    expect(options).toHaveLength(181);
    expect(options[0]?.key).toBe(TODAY);
    expect(options[1]?.key).toBe('2026-10-04');
    expect(options[60]?.key).toBe('2026-12-02');
    expect(options[61]?.key).toBe('2026-10-02');
    expect(options.at(-1)?.key).toBe('2026-06-05');
  });

  it('takes its own window and clips to min / max', () => {
    expect(
      buildDateOptions({ today: TODAY, past: 2, future: 1 }, FORMAT).map((o) => o.key),
    ).toEqual(['2026-10-03', '2026-10-04', '2026-10-02', '2026-10-01']);
    const clipped = buildDateOptions(
      { today: TODAY, min: '2026-10-02', max: '2026-10-05' },
      FORMAT,
    );
    expect(clipped.map((o) => o.key)).toEqual([
      '2026-10-03',
      '2026-10-04',
      '2026-10-05',
      '2026-10-02',
    ]);
  });
});

describe('parseTypedDate', () => {
  it('reads day and month names in either order, with or without a year', () => {
    expect(parseTypedDate('12 sep', TODAY, DAY_FIRST)).toBe('2026-09-12');
    expect(parseTypedDate('Sep 12', TODAY, DAY_FIRST)).toBe('2026-09-12');
    expect(parseTypedDate('12th September', TODAY, DAY_FIRST)).toBe('2026-09-12');
    expect(parseTypedDate('12 sept 2025', TODAY, DAY_FIRST)).toBe('2025-09-12');
    expect(parseTypedDate('sep 12, 2027', TODAY, DAY_FIRST)).toBe('2027-09-12');
  });

  it('reads numeric dates in the locale order, and ISO dates', () => {
    expect(parseTypedDate('12/9', TODAY, DAY_FIRST)).toBe('2026-09-12');
    expect(parseTypedDate('9/12', TODAY, MONTH_FIRST)).toBe('2026-09-12');
    expect(parseTypedDate('12.09.26', TODAY, DAY_FIRST)).toBe('2026-09-12');
    expect(parseTypedDate('12-9-2026', TODAY, DAY_FIRST)).toBe('2026-09-12');
    expect(parseTypedDate('2026-09-12', TODAY, MONTH_FIRST)).toBe('2026-09-12');
  });

  it('picks the nearest year to today when none is typed', () => {
    expect(parseTypedDate('5 jan', TODAY, DAY_FIRST)).toBe('2027-01-05');
    expect(parseTypedDate('20 jun', TODAY, DAY_FIRST)).toBe('2026-06-20');
  });

  it('understands the locale month names alongside English ones', () => {
    const german: TypedDateLocale = {
      months: ENGLISH_MONTH_NAMES.map((names, index) =>
        index === 2 ? ['mär', 'märz', ...names] : names,
      ),
      dayFirst: true,
    };
    expect(parseTypedDate('3 märz', TODAY, german)).toBe('2027-03-03');
    expect(parseTypedDate('3 mär.', TODAY, german)).toBe('2027-03-03');
  });

  it('refuses text that is not one date', () => {
    expect(parseTypedDate('hello', TODAY, DAY_FIRST)).toBeNull();
    expect(parseTypedDate('12', TODAY, DAY_FIRST)).toBeNull();
    expect(parseTypedDate('31 feb', TODAY, DAY_FIRST)).toBeNull();
    expect(parseTypedDate('13/13', TODAY, DAY_FIRST)).toBeNull();
    expect(parseTypedDate('ma 3', TODAY, DAY_FIRST)).toBeNull();
    expect(parseTypedDate('12 sep x', TODAY, DAY_FIRST)).toBeNull();
    expect(parseTypedDate('1 2 3 4', TODAY, DAY_FIRST)).toBeNull();
  });
});

describe('parseRelativeDate — shorthand from today (feat-write-less)', () => {
  // TODAY, 2026-10-03, is a Saturday.
  it.each([
    ['today', '2026-10-03'],
    ['Tomorrow', '2026-10-04'],
    ['yesterday', '2026-10-02'],
    ['3d', '2026-10-06'],
    ['2w', '2026-10-17'],
    ['1m', '2026-11-03'],
    ['1y', '2027-10-03'],
    ['+10', '2026-10-13'],
    ['-2d', '2026-10-01'],
    ['in 3 days', '2026-10-06'],
    ['in 2 weeks', '2026-10-17'],
    ['in 10', '2026-10-13'],
    ['2 weeks ago', '2026-09-19'],
    ['6 months', '2027-04-03'],
  ])('%s → %s', (typed, date) => {
    expect(parseRelativeDate(typed, TODAY, DAY_FIRST)).toBe(date);
    expect(parseTypedDate(typed, TODAY, DAY_FIRST)).toBe(date);
  });

  it('reads a weekday as the next such day after today', () => {
    expect(parseTypedDate('fri', TODAY, DAY_FIRST)).toBe('2026-10-09');
    expect(parseTypedDate('Friday', TODAY, DAY_FIRST)).toBe('2026-10-09');
    expect(parseTypedDate('next fri', TODAY, DAY_FIRST)).toBe('2026-10-09');
    expect(parseTypedDate('mon', TODAY, DAY_FIRST)).toBe('2026-10-05');
    // Today is a Saturday: "sat" is a week from now, never today.
    expect(parseTypedDate('sat', TODAY, DAY_FIRST)).toBe('2026-10-10');
  });

  it('understands the locale weekday names alongside English ones', () => {
    const german: TypedDateLocale = {
      ...DAY_FIRST,
      weekdays: [
        ['so', 'sonntag'],
        ['mo', 'montag'],
        ['di', 'dienstag'],
        ['mi', 'mittwoch'],
        ['do', 'donnerstag'],
        ['fr', 'freitag'],
        ['sa', 'samstag'],
      ],
    };
    expect(parseTypedDate('freitag', TODAY, german)).toBe('2026-10-09');
    expect(parseTypedDate('fri', TODAY, german)).toBe('2026-10-09');
  });

  it('keeps a month’s last day when a month is shorter', () => {
    expect(parseRelativeDate('1m', '2026-01-31', DAY_FIRST)).toBe('2026-02-28');
  });

  it('leaves absolute dates and noise to the rest of the reader', () => {
    expect(parseRelativeDate('12', TODAY, DAY_FIRST)).toBeNull();
    expect(parseRelativeDate('12 sep', TODAY, DAY_FIRST)).toBeNull();
    expect(parseRelativeDate('next', TODAY, DAY_FIRST)).toBeNull();
    expect(parseRelativeDate('in', TODAY, DAY_FIRST)).toBeNull();
    expect(parseRelativeDate('3x', TODAY, DAY_FIRST)).toBeNull();
    expect(parseRelativeDate('next 3d', TODAY, DAY_FIRST)).toBeNull();
    expect(parseRelativeDate('fri ago', TODAY, DAY_FIRST)).toBeNull();
  });
});

describe('a date typed in other digits (bug 61)', () => {
  it.each([
    ['١٢/٩', '2026-09-12'],
    ['१२ sep', '2026-09-12'],
    ['۱۲.۰۹.۲۰۲۶', '2026-09-12'],
    ['١٢\u200f/٩\u200f/٢٠٢٦', '2026-09-12'],
    ['٣d', '2026-10-06'],
  ])('%s → %s', (typed, date) => {
    expect(parseTypedDate(typed, TODAY, DAY_FIRST)).toBe(date);
  });
});
