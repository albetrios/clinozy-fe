import {
  clockTimeOptions,
  type CurrencyCode,
  type CurrencyDisplayPreference,
  currencyFormatOptions,
  dateFormatOptions,
  type DateFormatPreference,
  type FormatLocaleTag,
  type HourCyclePreference,
  intlLocaleFor,
  numberFormatOptions,
  type NumberStylePreference,
  resolvedTimeZone,
  type TimeZonePreference,
} from '@/lib/i18n/intl-config.ts';
import type { I18nLocale } from '@/lib/i18n/locales.ts';

export type LocaleFormatInput = {
  locale: I18nLocale;
  formatLocale: FormatLocaleTag;
  dateFormat: DateFormatPreference;
  hourCycle: HourCyclePreference;
  timeZone: TimeZonePreference;
  numberStyle: NumberStylePreference;
  currencyDisplay: CurrencyDisplayPreference;
  currencyCode: CurrencyCode;
};

export type FormatDateMeta = {
  /**
   * Treat a `Date` input as a civil calendar day (its local Y-M-D) and show
   * that day whatever the display timezone: it is formatted from its own
   * fields in UTC (noon), as {@link FormatDateMeta.wallClock} is, so no zone —
   * west of UTC or 12 hours and more east of it — moves the day. Opt-in —
   * absolute instants must not use this.
   */
  civilDay?: boolean;
  /**
   * Treat a `Date` input as a wall-clock date and time (its local fields) and
   * show it as written, in no timezone — a clinic-local 10:30 reads "10:30 am"
   * whatever the display timezone. Opt-in like `civilDay`; an instant never
   * uses it.
   */
  wallClock?: boolean;
};

/**
 * A local `Date`'s own reading as the same reading in UTC, to be formatted in
 * UTC so no display zone moves it: a wall clock keeps its time, a civil day
 * (calendars, placeholders — {@link FormatDateMeta.civilDay}) is pinned to noon.
 */
function asUtcReading(date: Date, keepTime: boolean): Date {
  return new Date(
    Date.UTC(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      keepTime ? date.getHours() : 12,
      keepTime ? date.getMinutes() : 0,
      keepTime ? date.getSeconds() : 0,
    ),
  );
}

/**
 * Format a date with the user's regional locale + timezone. Optional `options`
 * replace the stored date-format style (still always honour formatLocale /
 * timeZone) — use for one-off shapes like "weekday long" hero labels.
 * Pass `{ civilDay: true }` for calendar/placeholder day-of-month Dates.
 */
export function formatDateValue(
  iso: string | Date,
  prefs: LocaleFormatInput,
  options?: Intl.DateTimeFormatOptions,
  meta?: FormatDateMeta,
): string {
  const wallClock = meta?.wallClock === true;
  // A wall-clock value or a civil day is formatted from its own fields in UTC, so no zone moves it.
  const asWritten = iso instanceof Date && (wallClock || meta?.civilDay === true);
  const timeZone = asWritten ? 'UTC' : resolvedTimeZone(prefs.timeZone);
  let date: Date;
  if (typeof iso === 'string') date = new Date(iso);
  else date = asWritten ? asUtcReading(iso, wallClock) : iso;
  if (Number.isNaN(date.getTime())) return '—';
  const locale = intlLocaleFor(prefs.formatLocale);
  const baseOptions = options ?? dateFormatOptions(prefs.dateFormat, prefs.hourCycle);
  try {
    return new Intl.DateTimeFormat(locale, {
      ...baseOptions,
      ...(timeZone ? { timeZone } : {}),
    }).format(date);
  } catch {
    // Same posture as formatCurrencyValue: never let a bad locale/TZ crash UI.
    // Retry without timeZone (covers migrated-away IANA ids still in storage).
    try {
      return new Intl.DateTimeFormat(locale, baseOptions).format(date);
    } catch {
      return '—';
    }
  }
}

/** Whether the member's clock writes am and pm: the one picked in Appearance, else the locale's own. */
export function writesDayPeriod(prefs: LocaleFormatInput): boolean {
  const format = new Intl.DateTimeFormat(
    intlLocaleFor(prefs.formatLocale),
    clockTimeOptions(prefs.hourCycle),
  );
  return format.resolvedOptions().hour12 === true;
}

/** An instant's wall-clock fields in an IANA zone — numbers, ready for arithmetic. */
export interface ZonedClockParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/**
 * The wall clock an IANA zone shows at `instant` — the input to timezone
 * arithmetic (a zone's "today", its offset, a local date and time back to an
 * instant), never a display string: what the user reads goes through
 * {@link formatDateValue} and their own preferences.
 */
export function zonedClockParts(instant: Date, timeZone: string): ZonedClockParts {
  const fields = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(fields.find((part) => part.type === type)?.value ?? 0);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

export function formatNumberValue(
  value: number,
  prefs: LocaleFormatInput,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(intlLocaleFor(prefs.formatLocale), {
    ...numberFormatOptions(prefs.numberStyle),
    ...options,
  }).format(value);
}

/**
 * Money from minor units (cents, paise) in the user's format locale and
 * currency display. `options` refine the shape (e.g. no fraction digits for a
 * whole amount); they cannot change the style, the currency or a currency
 * display the user picked.
 */
export function formatCurrencyValue(
  cents: number,
  currency: string,
  prefs: LocaleFormatInput,
  options?: Intl.NumberFormatOptions,
): string {
  const code = (currency || prefs.currencyCode || 'USD').toUpperCase();
  const amount = cents / 100;
  try {
    return new Intl.NumberFormat(intlLocaleFor(prefs.formatLocale), {
      ...options,
      ...currencyFormatOptions(prefs.currencyDisplay),
      style: 'currency',
      currency: code,
    }).format(amount);
  } catch {
    // `Intl` throws `RangeError` on a malformed currency code (it validates the
    // alpha-3 ISO 4217 *shape*, not membership) — and `currency` comes straight
    // from the server. Never let one bad value crash the billing UI; fall back
    // to a plain number plus the raw code.
    return `${amount.toFixed(2)} ${code}`;
  }
}

export function formatRelativeTimeValue(
  iso: string | Date,
  prefs: LocaleFormatInput,
  base: Date = new Date(),
): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '—';

  const diffSeconds = Math.round((date.getTime() - base.getTime()) / 1000);
  const abs = Math.abs(diffSeconds);
  const intl = intlLocaleFor(prefs.formatLocale);
  const rtf = new Intl.RelativeTimeFormat(intl, { numeric: 'auto' });

  if (abs < 60) return rtf.format(diffSeconds, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSeconds / 3600), 'hour');
  return formatDateValue(date, prefs);
}
