import { useCallback } from 'react';

import { alwaysWritesYear } from '@/lib/i18n/format.ts';
import { appToday, localDateOf } from '@/shared/api/app/app-time.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';

/** "24 Sep 2026" — a day with its month and year. */
const DAY_WITH_YEAR: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
};

/**
 * A record's day as the section tables write it (H:4746–4760): "24 Sep 2026"
 * — or "24 Sep" in this year when `short` (the Invoices' 90px Date) and no date format was
 * chosen. A moment
 * — the Treatments' Date, the Payments' When — reads by the rooms' one time
 * rule instead (`useAppClock().moment`).
 */
export function useTableDay(): (civilDate: string, short?: boolean) => string {
  const { formatDate, prefs } = useLocaleFormat();
  return useCallback(
    (civilDate, short = false) => {
      const thisYear = civilDate.slice(0, 4) === appToday().slice(0, 4);
      return formatDate(
        localDateOf(civilDate),
        short && thisYear && !alwaysWritesYear(prefs)
          ? { day: 'numeric', month: 'short' }
          : DAY_WITH_YEAR,
        { civilDay: true },
      );
    },
    [formatDate, prefs],
  );
}
