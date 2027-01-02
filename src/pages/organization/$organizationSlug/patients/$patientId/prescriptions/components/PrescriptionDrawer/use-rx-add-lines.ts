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
import { type ReadableRxPadLine, rxPadFormLine } from './rx-pad.ts';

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
  /** How many more lines the form has room for (the 30 less the named ones). */
  const room = (): number =>
    Math.max(0, RX_LINES_MAX - namedRxLines(form.getValues('items')).length);
  /**
   * Adds the lines that fit and returns them. `unread`: lines the Pad holds past the ones it
   * reads — left out too when these fill the form.
   */
  const addLines = (lines: readonly RxFormLine[], unread = 0): readonly RxFormLine[] => {
    const items = form.getValues('items');
    const fits = room();
    const added = lines.slice(0, fits);
    if (added.length > 0)
      form.setValue('items', withRxLines(items, added), { shouldDirty: true });
    const left = lines.length - added.length + (lines.length >= fits ? unread : 0);
    if (left > 0) sayLeftOut(left);
    return added;
  };
  return {
    addLines,
    room,
    /**
     * The Pad's "Add N medicines" — and "Add and save" at a save (bug 158): its readable lines as
     * form lines, a toast for how many went in; returns that count.
     */
    addPadLines: (lines: readonly ReadableRxPadLine[], unread: number): number => {
      const { length: count } = addLines(lines.map(rxPadFormLine), unread);
      if (count > 0) notify.success(t(RX_KEYS.pad.added, { count }));
      return count;
    },
    /** "+ Add medicine" on a table with 30 rows. */
    sayFull: () =>
      notify.warning(t(RX_KEYS.limit.full, { max: RX_LINES_MAX }), LIMIT_TOAST),
  };
}
