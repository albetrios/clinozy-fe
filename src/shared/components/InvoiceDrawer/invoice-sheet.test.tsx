import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PRINT_TEMPLATE_TEST_IDS } from '@/shared/components/PrintTemplate/print-template.constants.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';
import { invoiceDetail } from '@/tests/utils/invoice-doubles.ts';
import { invoiceRecord, ledgerRow } from '@/tests/utils/payments-doubles.ts';

import { invoiceSheet } from './invoice-sheet.tsx';

/** A ₹500 bill all given back: nothing kept, nothing due — the server still says `paid` (D93). */
const refundedBill = invoiceRecord({
  total: 500,
  paid: 0,
  refunded: 500,
  due: 0,
  status: 'paid',
});

/** The bill's ledger as `fetchInvoice` reads it: the receipt, its refund CN-003 and a reversed CN-004. */
const refundedDetail = () => ({
  ...invoiceDetail(refundedBill),
  payments: [
    ledgerRow({ id: 'pay_receipt', kind: 'receipt', amount: 500 }),
    ledgerRow({
      id: 'pay_refund',
      kind: 'refund',
      direction: 'paid',
      amount: 500,
      creditNoteSeq: 3,
    }),
    ledgerRow({
      id: 'pay_undone',
      kind: 'refund',
      direction: 'paid',
      amount: 100,
      creditNoteSeq: 4,
      reversedByPaymentId: 'pay_reversal',
    }),
  ],
});

describe('invoiceSheet', () => {
  beforeEach(() => {
    useLocaleStore.setState({ formatLocale: 'en-IN', currencyCode: 'INR' });
  });

  afterEach(() => {
    useLocaleStore.setState({ formatLocale: 'en-US', currencyCode: 'USD' });
  });

  it("prints a fully refunded bill as Refunded and names its refund's credit note (bug 197)", () => {
    render(invoiceSheet(refundedDetail()));
    expect(screen.getByText('Status:').nextElementSibling).toHaveTextContent('Refunded');
    const summary = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.invoiceSummary);
    expect(
      within(summary).getByText('Credit note:').nextElementSibling,
    ).toHaveTextContent('CN-003');
    // The reversed refund wrote no credit note that still stands.
    expect(summary).not.toHaveTextContent('CN-004');
  });

  it('prints no credit note for a bill with no refund', () => {
    render(invoiceSheet(invoiceDetail(invoiceRecord({ status: 'paid', due: 0 }))));
    expect(screen.queryByText(/^Credit notes?:$/)).not.toBeInTheDocument();
  });

  it('names a store credit’s note from the notes read with the bill, the bill still Paid (MD33)', () => {
    render(
      invoiceSheet({
        ...invoiceDetail(invoiceRecord({ status: 'paid', due: 0 })),
        creditNotes: [{ id: 'icn_store', seq: 9, amount: 200, paymentId: null }],
      }),
    );
    expect(screen.getByText('Status:').nextElementSibling).toHaveTextContent('Paid');
    const summary = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.invoiceSummary);
    expect(
      within(summary).getByText('Store credit note:').nextElementSibling,
    ).toHaveTextContent('CN-009');
    expect(within(summary).queryByText(/^Credit notes?:$/)).toBeNull();
  });

  it('prints an old bill with a refund entry but no refunded amount as Paid with no refund’s note', () => {
    // Written before the server moved a refund out of paid (D93): its figures hold no refund.
    render(
      invoiceSheet({
        ...refundedDetail(),
        invoice: invoiceRecord({
          total: 500,
          paid: 500,
          refunded: 0,
          due: 0,
          status: 'paid',
        }),
      }),
    );
    expect(screen.getByText('Status:').nextElementSibling).toHaveTextContent('Paid');
    expect(screen.queryByText(/^Credit notes?:$/)).not.toBeInTheDocument();
    expect(screen.queryByText('Refunded:')).not.toBeInTheDocument();
  });
});
