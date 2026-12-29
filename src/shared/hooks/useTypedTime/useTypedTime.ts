import { useCallback } from 'react';

import { clockTimeOptions } from '@/lib/i18n/intl-config.ts';
import { appWallClock } from '@/shared/hooks/useAppClock/index.ts';
import { useLocaleFormat } from '@/shared/hooks/useLocaleFormat/index.ts';

/** Any day: the time alone is shown. */
const ANY_DAY = '2024-01-01';

/**
 * How a time set in a form reads — the time picker's tiles, working and opening hours, a follow-up:
 * as it is kept, "19:30", unless the member picked the 12-hour clock, then "7:30 pm".
 */
export function useTypedTime(): (time: string) => string {
  const { formatDate, prefs } = useLocaleFormat();
  return useCallback(
    (time: string) =>
      prefs.hourCycle === 'h12' && time !== ''
        ? formatDate(appWallClock(ANY_DAY, time), clockTimeOptions(prefs.hourCycle), {
            wallClock: true,
          })
        : time,
    [formatDate, prefs.hourCycle],
  );
}
