import { describe, expect, it } from 'vitest';

import type { InvoicePartyForm, PaidNowRow } from './invoice-form.ts';
import { paidNowReceived } from './invoice-paid-now.ts';

const PATIENT: InvoicePartyForm = {
  kind: 'patient',
  id: 'pat_kavya000000000000000',
  contactId: 'con_kavya000000000000000',
  name: 'Kavya Mehta',
  phone: '+919800000000',
};
/** Invoice #6 as the server saved it: ₹2,000 billed, nothing left (rupees). */
const OUTCOME = {
  invoiceId: 'inv_x',
  seq: 6,
  type: 'clinic' as const,
  planLinked: 0,
  total: 2000,
  due: 0,
};

function received(patch: {
  kind?: 'create' | 'copy' | 'edit';
  sale?: boolean;
  party?: InvoicePartyForm | null;
  paidNow?: PaidNowRow[];
  /** The saved bill's due, in rupees; null when the save's answer names none. */
  due?: number | null;
}) {
  return paidNowReceived({
    kind: patch.kind ?? 'create',
    sale: patch.sale ?? false,
    values: {
      party: patch.party === undefined ? PATIENT : patch.party,
      paidNow: patch.paidNow ?? [
        { mode: 'upi', amount: 150_000 },
        { mode: 'cash', amount: 50_000 },
      ],
      branchId: null,
    },
    fallbackBranchId: 'brn_main',
    outcome: { ...OUTCOME, due: patch.due === undefined ? OUTCOME.due : patch.due },
  });
}

describe('paidNowReceived', () => {
  it('is a patient’s payment on a new invoice, in rupees, with each mode', () => {
    expect(received({})).toEqual({
      amount: 2000,
      modes: ['upi', 'cash'],
      payerName: 'Kavya Mehta',
      paymentSeq: null,
      outcome: { kind: 'paid', invoiceSeq: 6 },
      patientId: PATIENT.id,
      contactId: PATIENT.contactId,
      branchId: 'brn_main',
    });
  });

  it('says what the saved bill still needs after it, in rupees as the server saved it', () => {
    expect(received({ due: 1200 })?.outcome).toEqual({
      kind: 'due',
      invoiceSeq: 6,
      due: 1200,
    });
  });

  // Bug 193: ₹3,540 paid on a bill saved at ₹4,130 — "paid in full" read the preview's due.
  it('takes the due from the saved bill — never "paid in full" while ₹590 is due', () => {
    expect(received({ due: 590 })?.outcome).toEqual({
      kind: 'due',
      invoiceSeq: 6,
      due: 590,
    });
  });

  it('says "paid in full" only when the saved bill has nothing left', () => {
    expect(received({ due: 0 })?.outcome).toEqual({ kind: 'paid', invoiceSeq: 6 });
  });

  it('keeps the toast when the save’s answer names no due — it never guesses "paid in full"', () => {
    expect(received({ due: null })).toBeNull();
  });

  it('keeps the toast for an edit, a sale, nothing paid now, or no patient contact', () => {
    expect(received({ kind: 'edit' })).toBeNull();
    expect(received({ sale: true })).toBeNull();
    expect(received({ paidNow: [{ mode: 'upi', amount: 0 }] })).toBeNull();
    expect(received({ party: null })).toBeNull();
    expect(received({ party: { ...PATIENT, contactId: null } })).toBeNull();
    expect(received({ party: { ...PATIENT, kind: 'contact' } })).toBeNull();
  });
});
