import { describe, expect, it } from 'vitest';

import {
  formatCurrencyValue,
  formatDateValue,
  formatNumberValue,
  type LocaleFormatInput,
  zonedClockParts,
} from '@/lib/i18n/format.ts';
import {
  DATE_FORMAT_PREFERENCES,
  dateFormatOptions,
  FORMAT_LOCALE_TAGS,
} from '@/lib/i18n/intl-config.ts';
import { withoutBidiMarks } from '@/tests/utils/bidi-marks.ts';

/** Build a full prefs object; formatting keys off `formatLocale` (region). */
function prefs(overrides: Partial<LocaleFormatInput> = {}): LocaleFormatInput {
  return {
    locale: 'en',
    formatLocale: 'en-US',
    dateFormat: 'auto',
    hourCycle: 'auto',
    timeZone: 'auto',
    numberStyle: 'auto',
    currencyDisplay: 'auto',
    currencyCode: 'USD',
    ...overrides,
  };
}

describe('formatDateValue', () => {
  const sample = '2026-06-25T14:30:45.000Z';

  it('formats full datetime per region (auto)', () => {
    const us = formatDateValue(sample, prefs({ formatLocale: 'en-US' }));
    const jp = formatDateValue(sample, prefs({ formatLocale: 'ja-JP' }));
    expect(us).toMatch(/\d/);
    expect(jp).toMatch(/\d/);
    expect(us).not.toBe(jp);
  });

  it('formats date-only and time-only parts', () => {
    const dateOnly = formatDateValue(sample, prefs({ dateFormat: 'date' }));
    const timeOnly = formatDateValue(sample, prefs(), dateFormatOptions('time'));
    expect(dateOnly).toMatch(/\d/);
    expect(timeOnly).toMatch(/\d/);
    expect(dateOnly).not.toContain(':');
  });

  it('overrides display timezone when an IANA zone is selected', () => {
    const tokyo = formatDateValue(
      sample,
      prefs({ timeZone: 'Asia/Tokyo' }),
      dateFormatOptions('time', 'h23'),
    );
    const nyc = formatDateValue(
      sample,
      prefs({ timeZone: 'America/New_York' }),
      dateFormatOptions('time', 'h23'),
    );
    expect(tokyo).toMatch(/\d/);
    expect(nyc).toMatch(/\d/);
    expect(tokyo).not.toBe(nyc);
  });

  it('keeps the civil day for local Date inputs under a foreign display TZ', () => {
    // Calendar/placeholder events use local-midnight Dates. A western TZ must
    // not shift June 18 → June 17 (the bug that shipped with timeZone wiring).
    const civil = new Date(2026, 5, 18);
    const label = formatDateValue(
      civil,
      prefs({
        formatLocale: 'en-US',
        dateFormat: 'date',
        timeZone: 'America/New_York',
      }),
      undefined,
      { civilDay: true },
    );
    expect(label).toMatch(/06\/18\/2026|6\/18\/2026/);
  });

  it.each([
    'Pacific/Auckland',
    'Pacific/Kiritimati',
    'Etc/GMT-12',
    'Pacific/Tongatapu',
    'Pacific/Pago_Pago',
    'Etc/GMT+12',
    'auto',
  ] as const)(
    'keeps the civil day in %s too — 12 hours and more from UTC',
    (timeZone) => {
      // Noon UTC shown in a zone at UTC+12 or more read the next day ("2 Dec").
      const label = formatDateValue(
        new Date(2026, 11, 1),
        prefs({ formatLocale: 'en-GB', timeZone }),
        { day: 'numeric', month: 'short' },
        { civilDay: true },
      );
      expect(label).toBe('1 Dec');
    },
  );

  it('does not pin noon for Date + time-bearing style without civilDay', () => {
    const instant = new Date(2026, 5, 18, 3, 0, 0);
    const withCivil = formatDateValue(
      instant,
      prefs({ timeZone: 'UTC' }),
      dateFormatOptions('time', 'h23'),
      { civilDay: true },
    );
    const absolute = formatDateValue(
      instant,
      prefs({ timeZone: 'UTC' }),
      dateFormatOptions('time', 'h23'),
    );
    // Civil noon UTC → 12:00; absolute 03:00 local may differ once TZ applied.
    expect(withCivil).not.toBe(absolute);
  });

  it('shows a wall-clock date and time as written, whatever the display timezone', () => {
    // A clinic-local 10:30 on 3 Oct is "10:30" in Tokyo, New York or device time.
    const slot = new Date(2026, 9, 3, 10, 30);
    const options: Intl.DateTimeFormatOptions = {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    };
    const labels = (['auto', 'Asia/Tokyo', 'America/New_York'] as const).map((timeZone) =>
      formatDateValue(slot, prefs({ formatLocale: 'en-GB', timeZone }), options, {
        wallClock: true,
      }),
    );
    expect(new Set(labels).size).toBe(1);
    expect(labels[0]).toMatch(/Sat,? 3 Oct,? 10:30/);
  });

  it('still shifts absolute ISO instants across display timezones', () => {
    const tokyo = formatDateValue(
      '2026-06-18T00:30:00.000Z',
      prefs({ dateFormat: 'date', timeZone: 'Asia/Tokyo' }),
    );
    const nyc = formatDateValue(
      '2026-06-18T00:30:00.000Z',
      prefs({ dateFormat: 'date', timeZone: 'America/New_York' }),
    );
    expect(tokyo).not.toBe(nyc);
  });

  it('applies custom options while still honouring format locale + timezone', () => {
    const label = formatDateValue(
      sample,
      prefs({ formatLocale: 'en-IN', timeZone: 'Asia/Kolkata' }),
      { weekday: 'long', month: 'long', day: 'numeric' },
    );
    expect(label).toMatch(/\d/);
    expect(label.length).toBeGreaterThan(5);
  });

  it('does not throw on an unsupported timeZone (retries without it)', () => {
    // Preferenced/migrated-away IANA ids must not crash date cells.
    expect(() =>
      formatDateValue(
        sample,
        prefs({
          timeZone: 'Not/A_Real_Zone' as LocaleFormatInput['timeZone'],
        }),
      ),
    ).not.toThrow();
    expect(
      formatDateValue(
        sample,
        prefs({
          timeZone: 'Not/A_Real_Zone' as LocaleFormatInput['timeZone'],
        }),
      ),
    ).toMatch(/\d/);
  });
});

describe('formatDateValue — a chosen date format', () => {
  const sample = '2026-06-25T14:30:45.000Z';
  const day: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  };
  const chosen = (
    overrides: Partial<LocaleFormatInput>,
    options?: Intl.DateTimeFormatOptions,
  ) =>
    formatDateValue(
      sample,
      prefs({ formatLocale: 'en-IN', timeZone: 'UTC', hourCycle: 'h23', ...overrides }),
      options,
    );

  it('writes a page’s full date in the chosen format, and leaves auto as the page wrote it', () => {
    const written = DATE_FORMAT_PREFERENCES.map((dateFormat) => [
      dateFormat,
      chosen({ dateFormat }, day),
    ]);
    expect(Object.fromEntries(written)).toEqual({
      auto: '25 Jun 2026',
      short: '25/06/26',
      medium: '25 Jun 2026',
      long: '25 June 2026',
      date: '25/06/2026',
      iso: '2026-06-25',
    });
    expect(chosen({ dateFormat: 'iso' }, { dateStyle: 'medium' })).toBe('2026-06-25');
  });

  it('writes a different date and time for every offered format', () => {
    const written = DATE_FORMAT_PREFERENCES.map((dateFormat) => chosen({ dateFormat }));
    expect(new Set(written).size).toBe(DATE_FORMAT_PREFERENCES.length);
    expect(chosen({ dateFormat: 'iso' })).toBe('2026-06-25, 14:30');
    expect(chosen({ dateFormat: 'iso', hourCycle: 'h12' })).toMatch(
      /^2026-06-25, 0?2:30\spm$/,
    );
  });

  it('is year-month-day with the digits 0-9 in every region we offer', () => {
    for (const { id } of FORMAT_LOCALE_TAGS)
      expect(chosen({ dateFormat: 'iso', formatLocale: id }, day), id).toBe('2026-06-25');
  });

  it('keeps the weekday and the time a page asks for, where the region puts them', () => {
    const iso = (formatLocale: LocaleFormatInput['formatLocale'], time = false) =>
      chosen(
        { dateFormat: 'iso', formatLocale },
        {
          weekday: 'long',
          ...day,
          ...(time ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
        },
      );
    expect(iso('en-IN')).toBe('Thursday, 2026-06-25');
    expect(iso('en-IN', true)).toBe('Thursday, 2026-06-25, 14:30');
    expect(iso('ko-KR')).toBe('2026-06-25 목요일');
    expect(iso('zh-CN')).toBe('2026-06-25星期四');
    expect(
      chosen(
        { dateFormat: 'iso' },
        { dateStyle: 'full', timeStyle: 'short', hour12: false },
      ),
    ).toBe('Thursday, 2026-06-25, 14:30');
  });

  it('isolates an ISO date that follows an Arabic weekday, so it never reads 25-06-2026', () => {
    const text = chosen(
      { dateFormat: 'iso', formatLocale: 'ar-SA' },
      { weekday: 'long', ...day },
    );
    expect(text).toContain('\u20662026-06-25\u2069');
    expect(withoutBidiMarks(text)).toBe('الخميس، 2026-06-25');
  });

  it('writes a day and month alone in the chosen format too: one page, one style', () => {
    const short = { day: 'numeric', month: 'short' } as const;
    const written = (dateFormat: 'auto' | 'iso') =>
      formatDateValue(
        '2026-06-04T09:00:00Z',
        prefs({ formatLocale: 'en-IN', dateFormat }),
        short,
      );
    expect(written('auto')).toBe('4 Jun');
    expect(written('iso')).toBe('2026-06-04');
  });

  it('leaves a heading, a month and year, a weekday and a time as the page asks', () => {
    const shapes: Intl.DateTimeFormatOptions[] = [
      { weekday: 'short', day: 'numeric', month: 'short' },
      { day: 'numeric', month: 'numeric' },
      { month: 'long', year: 'numeric' },
      { weekday: 'short' },
      { month: 'long' },
      dateFormatOptions('time', 'h23'),
    ];
    for (const shape of shapes)
      for (const dateFormat of DATE_FORMAT_PREFERENCES)
        expect(chosen({ dateFormat }, shape)).toBe(chosen({ dateFormat: 'auto' }, shape));
  });

  it('reads the day in the display time zone, and a civil day as it is', () => {
    const late = '2026-06-25T20:00:00.000Z';
    const iso = prefs({ dateFormat: 'iso', timeZone: 'Asia/Kolkata' });
    expect(formatDateValue(late, iso, day)).toBe('2026-06-26');
    expect(
      formatDateValue(
        new Date(2026, 5, 25),
        prefs({ dateFormat: 'iso', timeZone: 'Pacific/Auckland' }),
        day,
        { civilDay: true },
      ),
    ).toBe('2026-06-25');
  });
});

describe('formatCurrencyValue', () => {
  it('localizes currency by region', () => {
    const us = formatCurrencyValue(9900, 'USD', prefs({ formatLocale: 'en-US' }));
    const jp = formatCurrencyValue(9900, 'JPY', prefs({ formatLocale: 'ja-JP' }));
    expect(us).toMatch(/\$/);
    expect(jp).toMatch(/[\d¥]/);
  });

  it('takes shape options but keeps the currency and the chosen display', () => {
    const whole = { minimumFractionDigits: 0, maximumFractionDigits: 0 };
    expect(
      formatCurrencyValue(12345600, 'INR', prefs({ formatLocale: 'en-IN' }), whole),
    ).toBe('₹1,23,456');
    // An option cannot swap the currency, the style or the user's display.
    expect(
      formatCurrencyValue(9900, 'INR', prefs({ currencyDisplay: 'code' }), {
        currency: 'USD',
        style: 'decimal',
        currencyDisplay: 'symbol',
      }),
    ).toMatch(/^INR\s99\.00$/);
  });

  it('does not throw on a malformed server currency code (falls back gracefully)', () => {
    // Intl.NumberFormat throws RangeError on a non-alpha-3 currency; the billing
    // UI must never crash over one bad server value.
    for (const bad of ['US', 'USDD', '$$', '12']) {
      expect(() => formatCurrencyValue(1299, bad, prefs())).not.toThrow();
      expect(formatCurrencyValue(1299, bad, prefs())).toContain('12.99');
    }
  });
});

describe('formatNumberValue', () => {
  it('localizes numbers by region', () => {
    const us = formatNumberValue(1284.5, prefs({ formatLocale: 'en-US' }));
    const de = formatNumberValue(1284.5, prefs({ formatLocale: 'de-DE' }));
    expect(us).toMatch(/1/);
    expect(de).toMatch(/1/);
    expect(us).not.toBe(de);
  });
});

describe('zonedClockParts', () => {
  it('reads the wall clock of a zone, not the runtime one', () => {
    // 18:45 UTC is 00:15 the next day in Kolkata (+05:30).
    const instant = new Date('2026-10-03T18:45:30.000Z');
    expect(zonedClockParts(instant, 'Asia/Kolkata')).toEqual({
      year: 2026,
      month: 10,
      day: 4,
      hour: 0,
      minute: 15,
      second: 30,
    });
    expect(zonedClockParts(instant, 'UTC')).toMatchObject({ day: 3, hour: 18 });
  });

  it('keeps midnight at hour 0, never 24', () => {
    const midnight = new Date('2026-10-03T18:30:00.000Z');
    expect(zonedClockParts(midnight, 'Asia/Kolkata')).toMatchObject({ day: 4, hour: 0 });
  });
});
