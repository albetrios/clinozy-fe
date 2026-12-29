import { notify } from '@/shared/notify/index.ts';

/*
 * A number box that refused what was typed keeps showing it, with why, while the form holds the
 * value from before. Saving then would save a number other than the one on the screen, so whatever
 * saves asks here first (bug 91).
 */

/** Marks a number input whose typed figure is refused; its value is why, in words. */
export const REFUSED_NUMBER_ATTRIBUTE = 'data-refused-number';

/**
 * Send the person to the first refused number inside `root`, and say why it is refused — a table's
 * cell has no room for the words on a phone.
 *
 * @param root - The form or panel about to be saved or left.
 * @returns True when there is one: do not save.
 */
export function focusRefusedNumber(root: Element | null | undefined): boolean {
  const refused = root?.querySelector<HTMLElement>(`[${REFUSED_NUMBER_ATTRIBUTE}]`);
  if (!refused) return false;
  refused.focus();
  const why = refused.getAttribute(REFUSED_NUMBER_ATTRIBUTE);
  // One toast however often Save is pressed.
  if (why) notify.warning(why, { id: REFUSED_NUMBER_ATTRIBUTE });
  return true;
}
