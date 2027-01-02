import type { FieldPath } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { paiseOfRupees } from '@/lib/number-text.ts';
import type { InvoiceRecord } from '@/shared/api/app/invoices-contracts.ts';
import { apiErrorReason } from '@/shared/errors/errorHandler.ts';
import { usePaiseFormat } from '@/shared/hooks/usePaiseFormat/index.ts';

import { INVOICE_DRAWER_KEYS, INVOICE_DRAWER_NS } from './invoice-drawer.constants.ts';
import type { InvoiceStepId } from './invoice-drawer-view.ts';
import type { InvoiceFormValues } from './invoice-form.ts';

const K = INVOICE_DRAWER_KEYS;

/** A refusal the drawer words itself, and the field and step it goes on. */
interface InvoiceConflictRule {
  key: string;
  field?: FieldPath<InvoiceFormValues>;
  step?: InvoiceStepId;
}

/**
 * Why clinozy-be refuses a bill or a change (`409`, a stale save aside), in the screen's words,
 * and the field each goes on: "Paid now" above the bill or on a closed day, a settled invoice, a
 * total under what is paid, a used session, a treatment billed meanwhile, a Medical sale's.
 */
const CONFLICTS: ReadonlyMap<string, InvoiceConflictRule> = new Map([
  ['more_than_due', { key: K.refusals.moreThanDue, field: 'paidNow', step: 'payment' }],
  ['day_closed', { key: K.refusals.dayClosed, field: 'paidNow', step: 'payment' }],
  ['invoice_settled', { key: K.refusals.settled }],
  ['below_paid', { key: K.refusals.belowPaid, step: 'items' }],
  ['offering_in_use', { key: K.refusals.offeringInUse, step: 'items' }],
  ['treatment_billed', { key: K.refusals.treatmentBilled, step: 'items' }],
  ['invoice_of_sale', { key: K.refusals.ofSale }],
  ['sale_bill_changed', { key: K.refusals.saleBillChanged, step: 'items' }],
]);

/** A refusal the drawer knows, in its words. */
export interface InvoiceConflict {
  message: string;
  field?: FieldPath<InvoiceFormValues>;
  step?: InvoiceStepId;
}

/**
 * The drawer's one reading of a server refusal — the totals' preview caption and the save's toast
 * say the same words (bug 197). The server's floor under a changed total is what came in on the
 * bill, kept or refunded against a credit note (clinozy-be B16, `receivedOn`): a bill with a
 * refund says so and names that floor (paid + refunded), since the Paid it shows no longer holds
 * the refund. Null for a refusal the drawer does not word — the caller falls back to the server's.
 */
export function useInvoiceConflict(
  invoice: Pick<InvoiceRecord, 'paid' | 'refunded'> | null,
): (error: unknown) => InvoiceConflict | null {
  const { t } = useTranslation(INVOICE_DRAWER_NS);
  const formatPaise = usePaiseFormat();
  return (error) => {
    const rule = CONFLICTS.get(apiErrorReason(error) ?? '');
    if (!rule) return null;
    const refunded = rule.key === K.refusals.belowPaid && invoice && invoice.refunded > 0;
    const message = refunded
      ? t(K.refusals.belowReceived, {
          amount: formatPaise(paiseOfRupees(invoice.paid + invoice.refunded)),
        })
      : t(rule.key);
    return { message, field: rule.field, step: rule.step };
  };
}
