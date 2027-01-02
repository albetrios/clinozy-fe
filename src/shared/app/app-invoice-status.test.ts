import { describe, expect, it } from 'vitest';

import en from '@/locales/en/app.json';
import { ledgerRow } from '@/tests/utils/payments-doubles.ts';

import { APP_KEYS } from './app.constants.ts';
import { invoiceCreditNotes, invoiceShownStatus } from './app-invoice-status.ts';
import { INVOICE_STATUS_TONES, INVOICE_TYPE_TONES } from './app-tones.ts';

describe('invoiceShownStatus (bug 197)', () => {
  it('says Refunded for a paid bill whose money was all given back, Part refunded for some', () => {
    expect(invoiceShownStatus({ status: 'paid', paid: 0, refunded: 5500 })).toBe(
      'refunded',
    );
    expect(invoiceShownStatus({ status: 'paid', paid: 4500, refunded: 1000 })).toBe(
      'partRefunded',
    );
  });

  it('keeps the server’s word for a bill with no refund', () => {
    expect(invoiceShownStatus({ status: 'paid', paid: 5500, refunded: 0 })).toBe('paid');
    expect(invoiceShownStatus({ status: 'partial', paid: 400, refunded: 0 })).toBe(
      'partial',
    );
    expect(invoiceShownStatus({ status: 'unpaid', paid: 0, refunded: 0 })).toBe('unpaid');
  });

  it('says Part refunded for a bill that still owes after a refund, never "Partly paid"', () => {
    // ₹5,000 billed, ₹3,000 paid, ₹1,000 of it given back: ₹2,000 kept, ₹2,000 due.
    expect(invoiceShownStatus({ status: 'partial', paid: 2000, refunded: 1000 })).toBe(
      'partRefunded',
    );
    // Everything paid so far given back, the rest still owed: not fully refunded either.
    expect(invoiceShownStatus({ status: 'partial', paid: 0, refunded: 2000 })).toBe(
      'partRefunded',
    );
  });

  it('words and tones every shown status with the app’s other invoice statuses', () => {
    const words = en.invoiceStatuses;
    expect(APP_KEYS.invoiceStatuses.refunded).toBe('invoiceStatuses.refunded');
    expect(APP_KEYS.invoiceStatuses.partRefunded).toBe('invoiceStatuses.partRefunded');
    expect(words.refunded).toBe('Refunded');
    expect(words.partRefunded).toBe('Part refunded');
    expect(INVOICE_STATUS_TONES.paid).toBe('sage');
    expect(INVOICE_STATUS_TONES.refunded).toBe('plum');
    expect(INVOICE_STATUS_TONES.partRefunded).toBe('peach');
  });

  it('tones every shown status apart from the others and from the type pill beside it', () => {
    const statusTones = Object.values(INVOICE_STATUS_TONES);
    expect(new Set(statusTones).size).toBe(statusTones.length);
    for (const tone of [
      INVOICE_STATUS_TONES.refunded,
      INVOICE_STATUS_TONES.partRefunded,
    ]) {
      expect(Object.values(INVOICE_TYPE_TONES)).not.toContain(tone);
    }
    // Part refunded sits beside Paid (sage): never a green of its own (mint, lime).
    expect(['sage', 'mint', 'lime']).not.toContain(INVOICE_STATUS_TONES.partRefunded);
  });
});

describe('invoiceCreditNotes', () => {
  const ledger = [
    ledgerRow({ id: 'pay_receipt', kind: 'receipt' }),
    ledgerRow({ id: 'pay_twelve', kind: 'refund', creditNoteSeq: 12 }),
    ledgerRow({ id: 'pay_three', kind: 'refund', creditNoteSeq: 3 }),
    ledgerRow({
      id: 'pay_seven',
      kind: 'refund',
      creditNoteSeq: 7,
      reversedByPaymentId: 'pay_undo',
    }),
  ];

  it('lists the refunds still standing from the ledger when the notes were not read, oldest first', () => {
    expect(invoiceCreditNotes({ refunded: 500, payments: ledger })).toEqual({
      refunds: [3, 12],
      storeCredit: [],
    });
  });

  it('names the live notes the server lists — a store credit too, a reversed refund’s not (MD33)', () => {
    expect(
      invoiceCreditNotes({
        refunded: 500,
        payments: ledger,
        creditNotes: [
          { seq: 12, paymentId: 'pay_twelve' },
          { seq: 7, paymentId: 'pay_seven' },
          { seq: 9, paymentId: null },
          { seq: 3, paymentId: 'pay_three' },
        ],
      }),
    ).toEqual({ refunds: [3, 12], storeCredit: [9] });
  });

  it('names no refund’s note on a bill whose figures hold no refund, so PAID never sits beside one', () => {
    // An old bill: a refund entry, but the server's refunded_amount is 0 (written before D93).
    expect(
      invoiceCreditNotes({
        refunded: 0,
        payments: ledger,
        creditNotes: [
          { seq: 3, paymentId: 'pay_three' },
          { seq: 9, paymentId: null },
        ],
      }),
    ).toEqual({ refunds: [], storeCredit: [9] });
  });
});
