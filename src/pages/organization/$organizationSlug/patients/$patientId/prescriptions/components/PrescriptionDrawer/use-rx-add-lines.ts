import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { notify } from '@/shared/notify/index.ts';

import { RX_KEYS, RX_NS } from '../../prescriptions.constants.ts';
import {
  namedRxLines,
  RX_LINES_MAX,
  type RxFormLine,
  type RxFormValues,
  withRxLines,
} from './rx-form.ts';

/** A second refusal takes the first one's place. */
const LIMIT_TOAST = { id: 'rx-limit' };

/** Says how many lines did not fit the 30 — as they are added, or as a drawer starts with too many. */
export function useRxLimitNotice(): (left: number) => void {
  const { t } = useTranslation(RX_NS);
  return (left) =>
    notify.warning(
      t(RX_KEYS.limit.notAdded, { max: RX_LINES_MAX, count: left }),
      LIMIT_TOAST,
    );
}

/**
 * The one way lines are added to the form — the quick line, Browse, the Pad, Quick fill and the
 * side panel: those that fit the 30 a prescription holds, in order after the written ones, and
 * a toast for how many did not (bug 64).
 */
export function useRxAddLines(form: UseFormReturn<RxFormValues>) {
  const { t } = useTranslation(RX_NS);
  const sayLeftOut = useRxLimitNotice();
  return {
    /**
     * Adds the lines that fit and returns them. `unread`: lines the Pad holds past the ones it
     * reads — left out too when these fill the form.
     */
    addLines: (lines: readonly RxFormLine[], unread = 0): readonly RxFormLine[] => {
      const items = form.getValues('items');
      const room = Math.max(0, RX_LINES_MAX - namedRxLines(items).length);
      const added = lines.slice(0, room);
      if (added.length > 0)
        form.setValue('items', withRxLines(items, added), { shouldDirty: true });
      const left = lines.length - added.length + (lines.length >= room ? unread : 0);
      if (left > 0) sayLeftOut(left);
      return added;
    },
    /** "+ Add medicine" on a table with 30 rows. */
    sayFull: () =>
      notify.warning(t(RX_KEYS.limit.full, { max: RX_LINES_MAX }), LIMIT_TOAST),
  };
}
