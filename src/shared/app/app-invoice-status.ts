import type { InvoiceStatus } from '@/shared/api/app/app-money.ts';
import type {
  InvoiceCreditNote,
  InvoiceRecord,
} from '@/shared/api/app/invoices-contracts.ts';
import type { PaymentRecord } from '@/shared/api/app/payments-contracts.ts';

/** The word an invoice shows: the server's status, or what its refunds made of the bill. */
export type InvoiceShownStatus = InvoiceStatus | 'refunded' | 'partRefunded';

/**
 * The status an invoice shows (bug 197). The server keeps a bill whose money was given back
 * `paid` once nothing is due — paid + refunded = total (clinozy-be D93) — and sends what the
 * refunds gave back in `refunded`, moved out of `paid` (a reversed refund moves it back). So a bill
 * with a refund says "Refunded" when it is settled and none of its money is kept, and "Part
 * refunded" otherwise — a bill that still owes too (its due shows in the Paid / due cell), never
 * "Partly paid". A bill with no refund keeps the server's word. Read from the invoice alone —
 * never the reader. Its word is `APP_KEYS.invoiceStatuses[status]` (`app`), its pill
 * `INVOICE_STATUS_TONES[status]`.
 */
export function invoiceShownStatus(
  invoice: Pick<InvoiceRecord, 'status' | 'paid' | 'refunded'>,
): InvoiceShownStatus {
  if (invoice.refunded <= 0) return invoice.status;
  return invoice.status === 'paid' && invoice.paid <= 0 ? 'refunded' : 'partRefunded';
}

/** The credit notes a bill prints ("CN-001" is 1), oldest first. */
export interface InvoiceCreditNoteNumbers {
  /** The notes of its refunds still standing — printed with what was refunded. */
  refunds: number[];
  /** The notes of returns kept as store credit (no refund payment, MD33). */
  storeCredit: number[];
}

/**
 * The credit notes an invoice prints (bug 197). From its live notes
 * (`GET /app/invoices/{invoice_id}/credit-notes`) when they were read — a store credit writes one
 * with no ledger entry (MD33), a deleted refund takes its note with it, a reversed refund leaves
 * its note listed, so the ledger (`GET /app/payments?invoice_id=`) drops that one; else from the
 * ledger's refunds alone. A bill whose figures hold no refund (`refunded` 0 — an old bill written
 * before the server moved refunds out of paid, D93) names no refund's note, so a sheet that says
 * PAID never names a refund beside it.
 */
export function invoiceCreditNotes({
  refunded,
  payments,
  creditNotes,
}: {
  refunded: number;
  payments: readonly Pick<
    PaymentRecord,
    'id' | 'kind' | 'creditNoteSeq' | 'reversedByPaymentId'
  >[];
  creditNotes?: readonly Pick<InvoiceCreditNote, 'seq' | 'paymentId'>[];
}): InvoiceCreditNoteNumbers {
  const reversed = new Set(
    payments
      .filter(
        (payment) => payment.kind === 'refund' && payment.reversedByPaymentId !== null,
      )
      .map((payment) => payment.id),
  );
  const oldestFirst = (seqs: readonly number[]) => {
    const sorted = [...seqs];
    sorted.sort((left, right) => left - right);
    return sorted;
  };
  const refunds = creditNotes
    ? creditNotes
        .filter((note) => note.paymentId !== null && !reversed.has(note.paymentId))
        .map((note) => note.seq)
    : payments
        .filter((payment) => payment.kind === 'refund' && !reversed.has(payment.id))
        .map((payment) => payment.creditNoteSeq)
        .filter((seq): seq is number => seq !== null);
  const storeCredit = (creditNotes ?? [])
    .filter((note) => note.paymentId === null)
    .map((note) => note.seq);
  return {
    refunds: refunded > 0 ? oldestFirst(refunds) : [],
    storeCredit: oldestFirst(storeCredit),
  };
}
