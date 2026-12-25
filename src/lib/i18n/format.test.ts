import { describe, expect, it } from 'vitest';

import {
  formatCurrencyValue,
  formatDateValue,
  formatNumberValue,
  type LocaleFormatInput,
  zonedClockParts,
} from '@/lib/i18n/format.ts';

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
    const timeOnly = formatDateValue(sample, prefs({ dateFormat: 'time' }));
    expect(dateOnly).toMatch(/\d/);
    expect(timeOnly).toMatch(/\d/);
    expect(dateOnly).not.toContain(':');
  });

  it('overrides display timezone when an IANA zone is selected', () => {
    const tokyo = formatDateValue(
      sample,
      prefs({ dateFormat: 'time', hourCycle: 'h23', timeZone: 'Asia/Tokyo' }),
    );
    const nyc = formatDateValue(
      sample,
      prefs({ dateFormat: 'time', hourCycle: 'h23', timeZone: 'America/New_York' }),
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
      prefs({ dateFormat: 'time', hourCycle: 'h23', timeZone: 'UTC' }),
      undefined,
      { civilDay: true },
    );
    const absolute = formatDateValue(
      instant,
      prefs({ dateFormat: 'time', hourCycle: 'h23', timeZone: 'UTC' }),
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
