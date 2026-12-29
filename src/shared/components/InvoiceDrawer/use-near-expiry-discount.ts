import { useEffect } from 'react';
import type { UseFormReturn } from 'react-hook-form';

import type { InvoiceFormValues, InvoiceLineForm } from './invoice-form.ts';
import { nearExpiryDiscountChanges } from './invoice-lines.ts';
import type { InvoiceCatalog } from './use-invoice-catalog.ts';

/**
 * Keeps a sale's near-expiry discounts true to the packs its rows draw, however a quantity changed
 * — the stepper, the quick line, Browse or a prescription — until someone types a discount.
 */
export function useNearExpiryDiscount(
  form: UseFormReturn<InvoiceFormValues>,
  rows: readonly InvoiceLineForm[],
  { byKey }: Pick<InvoiceCatalog, 'byKey'>,
): void {
  useEffect(() => {
    for (const { index, discountPct } of nearExpiryDiscountChanges(rows, byKey)) {
      // Not a change of the person's: what they did change has marked the form already
      form.setValue(`items.${index}.discountPct`, discountPct);
    }
  }, [form, rows, byKey]);
}
