import type { FieldValues } from 'react-hook-form';

import { readExpiryMonth } from '@/shared/api/app/medicines-contracts.ts';
import {
  ItemsTextCell,
  type ItemsTextCellProps,
} from '@/shared/forms/ItemsField/index.ts';

/**
 * Room for the longest way an expiry month is written ("06 / 2028") and a little more, so what is
 * too long is refused rather than cut to another date.
 */
const EXPIRY_TEXT_MAX = 12;

/**
 * A batch's expiry in a row of items: a month and its year as the pack prints it — "06/28",
 * "06/2028", "6-2028", "062028" — shown as "06/28" once the cell is left (bug 87). Text that is
 * no month stays as typed, for the form's check to name.
 */
export function ExpiryCell<TForm extends FieldValues>(
  props: Omit<ItemsTextCellProps<TForm>, 'maxLength' | 'tidy' | 'align'>,
) {
  return (
    <ItemsTextCell
      {...props}
      maxLength={EXPIRY_TEXT_MAX}
      tidy={(text) => readExpiryMonth(text) ?? text}
    />
  );
}
