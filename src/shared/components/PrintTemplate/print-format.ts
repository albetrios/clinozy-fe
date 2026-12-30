import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import {
  formatCurrencyValue,
  formatDateValue,
  formatNumberValue,
  type LocaleFormatInput,
} from '@/lib/i18n/format.ts';
import { DEFAULT_CURRENCY_CODE } from '@/lib/i18n/intl-config.ts';
import { localDateOf } from '@/shared/api/app/app-time.ts';

import { PRINT_LANGUAGE, PRINT_TEMPLATE_NS } from './print-template.constants.ts';

/**
 * The papers' own format, the same for whoever prints: Indian English, day first,
 * digits 0-9. A paper is read at home, never on the printing person's screen.
 */
const PAPER: LocaleFormatInput = {
  locale: PRINT_LANGUAGE,
  formatLocale: 'en-IN',
  dateFormat: 'auto',
  hourCycle: 'auto',
  timeZone: 'auto',
  numberStyle: 'standard',
  currencyDisplay: 'symbol',
  currencyCode: DEFAULT_CURRENCY_CODE,
};

const LATIN_DIGITS = { numberingSystem: 'latn' } as const;

const TWO_DECIMALS = {
  ...LATIN_DIGITS,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
} as const;

const NUMERIC_DAY: Intl.DateTimeFormatOptions = {
  ...LATIN_DIGITS,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
};

/** The sheets' copy, always in the print language (Q-X2) — never the screen's. */
export function usePrintTranslation() {
  return useTranslation(PRINT_TEMPLATE_NS, { lng: PRINT_LANGUAGE });
}

/**
 * The sheets' number and date formats: one fixed paper style, never the
 * viewer's region, number style or date format — two people print the same
 * paper. Money is in `currency` (the organization's); a sheet without money
 * leaves it out.
 */
export function usePrintFormat(currency?: string) {
  return useMemo(
    () => ({
      /** Paise as money: "₹1,416.00". */
      money: (paise: number) =>
        formatCurrencyValue(
          Math.round(paise),
          currency ?? DEFAULT_CURRENCY_CODE,
          PAPER,
          TWO_DECIMALS,
        ),
      /** Paise as a plain amount, no symbol: "120.00". */
      amount: (paise: number) =>
        formatNumberValue(Math.round(paise) / 100, PAPER, TWO_DECIMALS),
      /** A whole percentage: "18.00%". */
      percent: (value: number) =>
        formatNumberValue(value / 100, PAPER, { ...TWO_DECIMALS, style: 'percent' }),
      /** A count: "8". */
      count: (value: number) => formatNumberValue(value, PAPER, LATIN_DIGITS),
      /** A calendar date, numeric: "24/09/2026". */
      date: (civilDate: string) =>
        formatDateValue(localDateOf(civilDate), PAPER, NUMERIC_DAY, { civilDay: true }),
    }),
    [currency],
  );
}
