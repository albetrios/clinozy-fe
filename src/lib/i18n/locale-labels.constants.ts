/**
 * The language and format pickers' words, choices and test ids. Apart from `locale.constants.ts`,
 * whose few keys the first paint reads: these load with the pickers (`pnpm size`).
 */
import {
  CURRENCY_CODES,
  CURRENCY_DISPLAY_PREFERENCES,
  type CurrencyCode,
  type CurrencyDisplayPreference,
  DATE_FORMAT_PREFERENCES,
  type DateFormatPreference,
  type FirstDayOfWeek,
  FORMAT_LOCALE_TAGS,
  type FormatLocaleTag,
  HOUR_CYCLE_PREFERENCES,
  type HourCyclePreference,
  type MeasurementSystem,
  NUMBER_STYLE_PREFERENCES,
  type NumberStylePreference,
  TEXT_DIRECTION_PREFERENCES,
  type TextDirectionPreference,
  TIME_ZONE_TAGS,
  type TimeZonePreference,
} from './intl-config.ts';
import { LOCALE_KEYS } from './locale.constants.ts';
import type { I18nLocale, TextDirection } from './locales.ts';

/** Resolved direction labels (preview of concrete ltr/rtl). */
export const DIRECTION_LABEL_KEYS: Record<TextDirection, string> = {
  ltr: 'direction.ltr',
  rtl: 'direction.rtl',
};

/** Preference picker labels including Auto. */
export const TEXT_DIRECTION_LABEL_KEYS: Record<TextDirectionPreference, string> = {
  auto: 'direction.auto',
  ltr: 'direction.ltr',
  rtl: 'direction.rtl',
};

export const FIRST_DAY_LABEL_KEYS: Record<FirstDayOfWeek, string> = {
  saturday: 'firstDay.saturday',
  sunday: 'firstDay.sunday',
  monday: 'firstDay.monday',
};

export const MEASUREMENT_LABEL_KEYS: Record<MeasurementSystem, string> = {
  metric: 'measurement.metric',
  imperial: 'measurement.imperial',
};

export const LOCALE_LABEL_KEYS: Record<I18nLocale, string> = {
  en: LOCALE_KEYS.en,
  es: LOCALE_KEYS.es,
  zh: LOCALE_KEYS.zh,
  fr: LOCALE_KEYS.fr,
  de: LOCALE_KEYS.de,
  ja: LOCALE_KEYS.ja,
  pt: LOCALE_KEYS.pt,
  ar: LOCALE_KEYS.ar,
  hi: LOCALE_KEYS.hi,
  ko: LOCALE_KEYS.ko,
  it: LOCALE_KEYS.it,
};

export const DATE_FORMAT_LABEL_KEYS: Record<DateFormatPreference, string> = {
  auto: 'dateFormat.auto',
  short: 'dateFormat.short',
  medium: 'dateFormat.medium',
  long: 'dateFormat.long',
  iso: 'dateFormat.iso',
  date: 'dateFormat.date',
};

export const HOUR_CYCLE_LABEL_KEYS: Record<HourCyclePreference, string> = {
  auto: 'hourCycle.auto',
  h12: 'hourCycle.h12',
  h23: 'hourCycle.h23',
};

export const NUMBER_STYLE_LABEL_KEYS: Record<NumberStylePreference, string> = {
  auto: 'numberStyle.auto',
  standard: 'numberStyle.standard',
  compact: 'numberStyle.compact',
  engineering: 'numberStyle.engineering',
  scientific: 'numberStyle.scientific',
};

export const CURRENCY_DISPLAY_LABEL_KEYS: Record<CurrencyDisplayPreference, string> = {
  auto: 'currencyDisplay.auto',
  symbol: 'currencyDisplay.symbol',
  narrowSymbol: 'currencyDisplay.narrowSymbol',
  code: 'currencyDisplay.code',
  name: 'currencyDisplay.name',
};

export const DATE_FORMAT_PREFERENCE_LIST = DATE_FORMAT_PREFERENCES;
export const HOUR_CYCLE_PREFERENCE_LIST = HOUR_CYCLE_PREFERENCES;
export const NUMBER_STYLE_PREFERENCE_LIST = NUMBER_STYLE_PREFERENCES;
export const CURRENCY_DISPLAY_PREFERENCE_LIST = CURRENCY_DISPLAY_PREFERENCES;
/** Ordered list of text-direction preference ids for the prefs UI. */
export const TEXT_DIRECTION_PREFERENCE_LIST = TEXT_DIRECTION_PREFERENCES;

const FORMAT_LOCALE_LABELS: Record<FormatLocaleTag, string> = {
  'en-US': 'English (United States)',
  'en-GB': 'English (United Kingdom)',
  'en-IN': 'English (India)',
  'en-AU': 'English (Australia)',
  'es-ES': 'Spanish (Spain)',
  'es-MX': 'Spanish (Mexico)',
  'es-AR': 'Spanish (Argentina)',
  'fr-FR': 'French (France)',
  'fr-CA': 'French (Canada)',
  'de-DE': 'German (Germany)',
  'de-AT': 'German (Austria)',
  'it-IT': 'Italian (Italy)',
  'pt-BR': 'Portuguese (Brazil)',
  'pt-PT': 'Portuguese (Portugal)',
  'nl-NL': 'Dutch (Netherlands)',
  'pl-PL': 'Polish (Poland)',
  'ru-RU': 'Russian (Russia)',
  'tr-TR': 'Turkish (Turkey)',
  'ja-JP': 'Japanese (Japan)',
  'ko-KR': 'Korean (Korea)',
  'zh-CN': 'Chinese (Simplified)',
  'zh-TW': 'Chinese (Traditional)',
  'zh-HK': 'Chinese (Hong Kong)',
  'hi-IN': 'Hindi (India)',
  'bn-IN': 'Bengali (India)',
  'ta-IN': 'Tamil (India)',
  'ar-SA': 'Arabic (Saudi Arabia)',
  'ar-EG': 'Arabic (Egypt)',
  'he-IL': 'Hebrew (Israel)',
  'th-TH': 'Thai (Thailand)',
  'vi-VN': 'Vietnamese (Vietnam)',
  'id-ID': 'Indonesian (Indonesia)',
  'ms-MY': 'Malay (Malaysia)',
  'sv-SE': 'Swedish (Sweden)',
  'nb-NO': 'Norwegian (Norway)',
  'da-DK': 'Danish (Denmark)',
  'fi-FI': 'Finnish (Finland)',
};

const CURRENCY_LABELS: Record<CurrencyCode, string> = {
  USD: 'US Dollar (USD)',
  EUR: 'Euro (EUR)',
  GBP: 'British Pound (GBP)',
  JPY: 'Japanese Yen (JPY)',
  CNY: 'Chinese Yuan (CNY)',
  INR: 'Indian Rupee (INR)',
  AUD: 'Australian Dollar (AUD)',
  CAD: 'Canadian Dollar (CAD)',
  CHF: 'Swiss Franc (CHF)',
  SAR: 'Saudi Riyal (SAR)',
  AED: 'UAE Dirham (AED)',
  BRL: 'Brazilian Real (BRL)',
  MXN: 'Mexican Peso (MXN)',
  KRW: 'South Korean Won (KRW)',
  SGD: 'Singapore Dollar (SGD)',
  ZAR: 'South African Rand (ZAR)',
  ARS: 'Argentine Peso (ARS)',
  PLN: 'Polish Złoty (PLN)',
  RUB: 'Russian Ruble (RUB)',
  TRY: 'Turkish Lira (TRY)',
  TWD: 'New Taiwan Dollar (TWD)',
  HKD: 'Hong Kong Dollar (HKD)',
  EGP: 'Egyptian Pound (EGP)',
  ILS: 'Israeli Shekel (ILS)',
  THB: 'Thai Baht (THB)',
  VND: 'Vietnamese Đồng (VND)',
  IDR: 'Indonesian Rupiah (IDR)',
  MYR: 'Malaysian Ringgit (MYR)',
  SEK: 'Swedish Krona (SEK)',
  NOK: 'Norwegian Krone (NOK)',
  DKK: 'Danish Krone (DKK)',
};

const TIME_ZONE_LABELS: Record<TimeZonePreference, string> = {
  auto: 'Clinic timezone',
  UTC: 'UTC',
  'America/New_York': 'Eastern Time (US & Canada)',
  'America/Chicago': 'Central Time (US & Canada)',
  'America/Denver': 'Mountain Time (US & Canada)',
  'America/Los_Angeles': 'Pacific Time (US & Canada)',
  'America/Anchorage': 'Alaska',
  'Pacific/Honolulu': 'Hawaii',
  'America/Toronto': 'Toronto',
  'America/Vancouver': 'Vancouver',
  'America/Mexico_City': 'Mexico City',
  'America/Sao_Paulo': 'São Paulo',
  'America/Argentina/Buenos_Aires': 'Buenos Aires',
  'Europe/London': 'London',
  'Europe/Dublin': 'Dublin',
  'Europe/Paris': 'Paris / Central Europe',
  'Europe/Berlin': 'Berlin',
  'Europe/Amsterdam': 'Amsterdam',
  'Europe/Rome': 'Rome',
  'Europe/Madrid': 'Madrid',
  'Europe/Stockholm': 'Stockholm',
  'Europe/Oslo': 'Oslo',
  'Europe/Copenhagen': 'Copenhagen',
  'Europe/Helsinki': 'Helsinki',
  'Europe/Warsaw': 'Warsaw',
  'Europe/Moscow': 'Moscow',
  'Europe/Istanbul': 'Istanbul',
  'Africa/Cairo': 'Cairo',
  'Africa/Johannesburg': 'Johannesburg',
  'Asia/Dubai': 'Dubai',
  'Asia/Riyadh': 'Riyadh',
  'Asia/Jerusalem': 'Jerusalem',
  'Asia/Kolkata': 'India (Kolkata)',
  'Asia/Bangkok': 'Bangkok',
  'Asia/Singapore': 'Singapore',
  'Asia/Hong_Kong': 'Hong Kong',
  'Asia/Shanghai': 'China (Shanghai)',
  'Asia/Taipei': 'Taipei',
  'Asia/Tokyo': 'Tokyo',
  'Asia/Seoul': 'Seoul',
  'Asia/Jakarta': 'Jakarta',
  'Asia/Kuala_Lumpur': 'Kuala Lumpur',
  'Asia/Ho_Chi_Minh': 'Ho Chi Minh City',
  'Australia/Sydney': 'Sydney',
  'Australia/Melbourne': 'Melbourne',
  'Australia/Perth': 'Perth',
  'Pacific/Auckland': 'Auckland',
};

/** Regional formats, in the order they are offered. */
export const FORMAT_LOCALE_LIST = FORMAT_LOCALE_TAGS.map((id) => ({
  id,
  label: FORMAT_LOCALE_LABELS[id],
}));

/** Currencies, in the order they are offered. */
export const CURRENCY_CODE_LIST = CURRENCY_CODES.map((id) => ({
  id,
  label: CURRENCY_LABELS[id],
}));

/** Time zones, in the order they are offered; `auto` is the clinic's own. */
export const TIME_ZONE_LIST = TIME_ZONE_TAGS.map((id) => ({
  id,
  label: TIME_ZONE_LABELS[id],
}));

export const LOCALE_TEST_IDS = {
  languageCard: 'language-prefs',
  dateTimeCard: 'date-time-prefs',
  moneyCard: 'money-prefs',
  menuItem: (code: string) => `language-${code}`,
  dateFormatItem: (style: string) => `date-format-${style}`,
  hourCycleItem: (style: string) => `hour-cycle-${style}`,
  textDirectionItem: (style: string) => `text-direction-${style}`,
  numberStyleItem: (style: string) => `number-style-${style}`,
  currencyDisplayItem: (style: string) => `currency-display-${style}`,
} as const;
