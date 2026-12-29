import { afterEach, describe, expect, it, vi } from 'vitest';

import { deviceIsIn } from '@/tests/utils/device-time-zone.ts';

import {
  clockHourOptions,
  clockTimeOptions,
  currencyFormatOptions,
  dateFormatOptions,
  defaultCurrencyForFormatLocale,
  defaultFormatLocaleForUi,
  intlLocaleFor,
  isInIndia,
  normalizeCurrencyCode,
  normalizeCurrencyDisplayPreference,
  normalizeDateFormatPreference,
  normalizeFormatLocaleTag,
  normalizeHourCyclePreference,
  normalizeNumberStylePreference,
  normalizeTimeZonePreference,
  numberFormatOptions,
  regionLocaleFacts,
  regionOf,
  resolvedTextDirection,
  resolvedTimeZone,
} from './intl-config.ts';

describe('normalizeFormatLocaleTag', () => {
  it('keeps a valid tag, maps a UI locale, then falls back to India', () => {
    expect(normalizeFormatLocaleTag('ja-JP')).toBe('ja-JP');
    expect(normalizeFormatLocaleTag('xx-YY', 'hi')).toBe('hi-IN');
    expect(normalizeFormatLocaleTag(undefined, 'de')).toBe('de-DE');
    expect(normalizeFormatLocaleTag('nope', undefined)).toBe('en-IN');
    expect(normalizeFormatLocaleTag(undefined, undefined)).toBe('en-IN');
  });
});

describe('regionOf / defaultCurrencyForFormatLocale', () => {
  it('extracts the uppercase region subtag (empty when absent)', () => {
    expect(regionOf('en-IN')).toBe('IN');
    expect(regionOf('pt-br')).toBe('BR');
    expect(regionOf('en')).toBe('');
  });

  it('maps regions to their transaction currency with an INR fallback', () => {
    expect(defaultCurrencyForFormatLocale('en-GB')).toBe('GBP');
    expect(defaultCurrencyForFormatLocale('hi-IN')).toBe('INR');
    expect(defaultCurrencyForFormatLocale('de-DE')).toBe('EUR');
    expect(defaultCurrencyForFormatLocale('ja-JP')).toBe('JPY');
    expect(defaultCurrencyForFormatLocale('xx-ZZ')).toBe('INR');
    expect(defaultCurrencyForFormatLocale('en')).toBe('INR');
  });
});

describe('isInIndia', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['Asia/Kolkata', undefined, true],
    ['Asia/Calcutta', 'auto', true],
    ['America/New_York', 'Asia/Kolkata', true],
    ['America/New_York', 'auto', false],
    ['Asia/Dubai', undefined, false],
  ])('a device in %s with %s saved: %s', (device, saved, expected) => {
    deviceIsIn(device);
    expect(isInIndia(saved)).toBe(expected);
  });
});

describe('regionLocaleFacts', () => {
  it('derives first day of week and measurement system per region', () => {
    expect(regionLocaleFacts('en-US')).toEqual({
      firstDayOfWeek: 'sunday',
      measurementSystem: 'imperial',
    });
    expect(regionLocaleFacts('ar-SA').firstDayOfWeek).toBe('saturday');
    expect(regionLocaleFacts('de-DE')).toEqual({
      firstDayOfWeek: 'monday',
      measurementSystem: 'metric',
    });
  });
});

describe('text direction', () => {
  it('auto follows the UI language; explicit prefs force the direction', () => {
    expect(resolvedTextDirection('auto', 'en')).toBe('ltr');
    expect(resolvedTextDirection('auto', 'ar')).toBe('rtl');
    expect(resolvedTextDirection('rtl', 'en')).toBe('rtl');
    expect(resolvedTextDirection('ltr', 'ar')).toBe('ltr');
  });
});

describe('timezone preference', () => {
  it('normalizes unknown zones to auto and resolves auto to device-local', () => {
    expect(normalizeTimeZonePreference('Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(normalizeTimeZonePreference('Mars/Olympus_Mons')).toBe('auto');
    expect(normalizeTimeZonePreference(undefined)).toBe('auto');
    expect(resolvedTimeZone('auto')).toBeUndefined();
    expect(resolvedTimeZone('UTC')).toBe('UTC');
  });
});

describe('preference normalizers', () => {
  it('accept catalog values and coerce garbage to auto/defaults', () => {
    expect(normalizeDateFormatPreference('iso')).toBe('iso');
    expect(normalizeDateFormatPreference('bogus')).toBe('auto');
    // Formats once offered: a saved one reads as the nearest that still is.
    expect(normalizeDateFormatPreference('full')).toBe('long');
    expect(normalizeDateFormatPreference('time')).toBe('auto');
    expect(normalizeDateFormatPreference('datetime')).toBe('date');
    expect(normalizeHourCyclePreference('h23')).toBe('h23');
    expect(normalizeHourCyclePreference('25h')).toBe('auto');
    expect(normalizeNumberStylePreference('compact')).toBe('compact');
    expect(normalizeNumberStylePreference('roman')).toBe('auto');
    expect(normalizeCurrencyDisplayPreference('code')).toBe('code');
    expect(normalizeCurrencyDisplayPreference('seashells')).toBe('auto');
    expect(normalizeCurrencyCode('EUR')).toBe('EUR');
    expect(normalizeCurrencyCode('DOGE')).toBe('INR');
    expect(normalizeCurrencyCode(undefined)).toBe('INR');
  });
});

describe('defaultFormatLocaleForUi / intlLocaleFor', () => {
  it('maps every UI language to its regional format locale', () => {
    expect(defaultFormatLocaleForUi('en')).toBe('en-IN');
    expect(defaultFormatLocaleForUi('hi')).toBe('hi-IN');
    expect(defaultFormatLocaleForUi('ja')).toBe('ja-JP');
    expect(intlLocaleFor('en-GB')).toBe('en-GB');
  });
});

describe('dateFormatOptions', () => {
  it('maps each preset to its Intl options', () => {
    expect(dateFormatOptions('short')).toEqual({
      dateStyle: 'short',
      timeStyle: 'short',
    });
    expect(dateFormatOptions('medium').dateStyle).toBe('medium');
    expect(dateFormatOptions('long')).toEqual({
      dateStyle: 'long',
      timeStyle: 'medium',
    });
    expect(dateFormatOptions('iso')).toEqual({
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    expect(dateFormatOptions('date')).toEqual({
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    expect(dateFormatOptions('time')).toEqual({
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    // auto/unknown falls through to the numeric date+time default.
    expect(dateFormatOptions('auto').hour).toBe('2-digit');
  });

  it('threads the hour-cycle preference through as hour12', () => {
    expect(dateFormatOptions('short', 'h12').hour12).toBe(true);
    expect(dateFormatOptions('short', 'h23').hour12).toBe(false);
    expect(dateFormatOptions('short', 'auto').hour12).toBeUndefined();
    // Pure-date presets never carry an hour cycle.
    expect(dateFormatOptions('date', 'h12').hour12).toBeUndefined();
  });
});

describe('clock times and hours', () => {
  const at = (hours: number, minutes: number) =>
    new Date(Date.UTC(2026, 11, 28, hours, minutes));
  const text = (locale: string, options: Intl.DateTimeFormatOptions, date: Date) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })
      .format(date)
      .replace(/\s/gu, ' ');

  it.each([
    ['en-US', 'auto', '11:00 PM', '9 AM'],
    ['en-US', 'h23', '23:00', '09:00'],
    ['en-US', 'h12', '11:00 PM', '9 AM'],
    ['de-DE', 'auto', '23:00', '09 Uhr'],
    ['de-DE', 'h12', '11:00 PM', '9 AM'],
  ] as const)('%s with the %s clock reads %s and %s', (locale, cycle, time, hour) => {
    expect(text(locale, clockTimeOptions(cycle), at(23, 0))).toBe(time);
    expect(text(locale, clockHourOptions(cycle), at(9, 0))).toBe(hour);
  });

  it('starts a 24-hour day at 00:05, never 24:05', () => {
    expect(text('en-US', clockTimeOptions('h23'), at(0, 5))).toBe('00:05');
  });
});

describe('number & currency format options', () => {
  it('maps number styles to Intl notation options', () => {
    expect(numberFormatOptions('compact')).toEqual({
      notation: 'compact',
      maximumFractionDigits: 1,
    });
    expect(numberFormatOptions('engineering').notation).toBe('engineering');
    expect(numberFormatOptions('scientific').notation).toBe('scientific');
    expect(numberFormatOptions('standard')).toEqual({ useGrouping: true });
    expect(numberFormatOptions('auto')).toEqual({});
  });

  it('currency display auto omits the option; explicit values pass through', () => {
    expect(currencyFormatOptions('auto')).toEqual({});
    expect(currencyFormatOptions('code')).toEqual({ currencyDisplay: 'code' });
    expect(currencyFormatOptions('name')).toEqual({ currencyDisplay: 'name' });
  });
});
