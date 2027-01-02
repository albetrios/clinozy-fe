import { rupeesOfPaise } from '@/lib/number-text.ts';
import type { ReceivedPayment } from '@/shared/components/PaymentReceived/index.ts';

import { type InvoiceFormValues, paidNowSplits, paidNowTotal } from './invoice-form.ts';
import type { InvoiceDrawerOutcome } from './use-invoice-drawer.ts';

/**
 * A new clinic or consultation invoice saved with "Paid now" for a patient, as Payment received
 * shows it (`feat-payment-celebration` D9) — or null: an edit, a Medical sale, nothing paid now,
 * no patient's contact, or a save whose answer names no due keep the save's toast. What is still
 * due is the saved bill's (`outcome.due`, rupees, the server's answer to the save) — never the
 * drawer's preview, which can lag a change made just before Save or miss a price changed on the
 * server meanwhile (bug 193). clinozy-be does not return the receipt's number on an invoice
 * create, so the view names the modes alone.
 */
export function paidNowReceived({
  kind,
  sale,
  values,
  fallbackBranchId,
  outcome,
}: {
  kind: 'create' | 'copy' | 'edit';
  sale: boolean;
  values: Pick<InvoiceFormValues, 'party' | 'paidNow' | 'branchId'>;
  fallbackBranchId: string;
  outcome: InvoiceDrawerOutcome;
}): ReceivedPayment | null {
  const { party } = values;
  const paid = paidNowTotal(values.paidNow);
  if (kind === 'edit' || sale || paid <= 0) return null;
  if (party?.kind !== 'patient' || party.contactId === null) return null;
  const { due } = outcome;
  if (due === null) return null;
  return {
    amount: rupeesOfPaise(paid),
    modes: paidNowSplits(values.paidNow).map((split) => split.mode),
    payerName: party.name,
    paymentSeq: null,
    outcome:
      due > 0
        ? { kind: 'due', invoiceSeq: outcome.seq, due }
        : { kind: 'paid', invoiceSeq: outcome.seq },
    patientId: party.id,
    contactId: party.contactId,
    branchId: values.branchId ?? fallbackBranchId,
  };
}
