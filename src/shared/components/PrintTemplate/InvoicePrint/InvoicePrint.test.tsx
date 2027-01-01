import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { axe } from 'vitest-axe';

import {
  invoicePartyOf,
  type InvoiceRecord,
  invoiceWire as invoiceWireSchema,
  toInvoiceRecord,
} from '@/shared/api/app/invoices-contracts.ts';
import { invoiceCreditNotes } from '@/shared/app/app-invoice-status.ts';
import { PRINT_TEMPLATE_TEST_IDS } from '@/shared/components/PrintTemplate/print-template.constants.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';
import { invoiceDetail, TEST_PEEL_ID } from '@/tests/utils/invoice-doubles.ts';
import { invoiceRecord, invoiceWire } from '@/tests/utils/payments-doubles.ts';

import { InvoicePrint, type InvoicePrintProps } from './InvoicePrint.tsx';

/** One line of Research Peel as the server priced it: ₹1,650.50 × 2, 10% off, 18% GST on top. */
const PEEL_LINE: InvoiceRecord['items'][number] = {
  id: 'iitm_peel0000000000000000',
  lineNumber: 1,
  offeringId: TEST_PEEL_ID,
  medicineId: null,
  name: 'Research Peel',
  description: null,
  packSize: null,
  hsnCode: null,
  qty: 2,
  rate: 1650.5,
  discountPct: 10,
  discountAmount: 330.1,
  gstPct: 18,
  isGstInclusive: false,
  taxableAmount: 2970.9,
  gstAmount: 534.76,
  amount: 3505.66,
  suggestionId: null,
  patientOfferingId: null,
  treatmentIds: [],
  batchNo: null,
};

/** A clinic invoice with that line, ₹1,000 paid — as `fetchInvoice` reads it. */
const peelInvoice = (overrides: Partial<InvoiceRecord> = {}) =>
  invoiceRecord({
    type: 'clinic',
    items: [PEEL_LINE],
    subtotal: 3301,
    discountTotal: 330.1,
    taxableTotal: 2970.9,
    gstTotal: 534.76,
    total: 3505.66,
    paid: 1000,
    due: 2505.66,
    status: 'partial',
    remark: null,
    ...overrides,
  });

/** The sheet's props for an invoice, as `invoiceSheet` hands them. */
function propsFor(invoice: InvoiceRecord = peelInvoice()): InvoicePrintProps {
  const detail = invoiceDetail(invoice);
  return {
    invoice: detail.invoice,
    party: detail.party,
    organization: detail.sheet.organization,
    branch: detail.sheet.branch,
  };
}

const field = (label: string) => screen.getByText(label).nextElementSibling;

/** Each row of the items table as its cells' text. */
function tableRows() {
  return within(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.invoiceItems))
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
}

describe('InvoicePrint', () => {
  beforeEach(() => {
    useLocaleStore.setState({ formatLocale: 'en-IN', currencyCode: 'INR' });
  });

  afterEach(() => {
    useLocaleStore.setState({
      formatLocale: 'en-US',
      currencyCode: 'USD',
      numberStyle: 'auto',
    });
  });

  it('prints the patient and the invoice details — its statutory number (H:437–438)', () => {
    render(<InvoicePrint {...propsFor()} />);
    expect(screen.getByText('Patient Information')).toBeInTheDocument();
    expect(screen.getByText('Invoice Details')).toBeInTheDocument();
    expect(field('Name:')).toHaveTextContent('Kavya Mehta');
    expect(field('Name:')).toHaveClass('uppercase', 'font-bold');
    // "91" and the ten digits.
    expect(field('Phone:')).toHaveTextContent('919825005865');
    expect(field('Invoice Date:')).toHaveTextContent('10/10/2026');
    expect(field('Invoice #:')).toHaveTextContent('2026-27/0005');
    expect(field('Status:')).toHaveTextContent('Partly paid');
    expect(field('Status:')).toHaveClass('uppercase');
  });

  it("prints each line's amount, discount, GST and net as the server keeps them, and their totals (H:442–444)", () => {
    render(<InvoicePrint {...propsFor()} />);
    expect(tableRows()).toEqual([
      ['Item', 'Pack Size', 'Qty', 'Amount', 'Discount', 'GST', 'Net Amt.'],
      ['Research Peel', '', '2', '₹3,301.00', '10.00%', '18.00%', '₹3,505.66'],
      ['', '₹3,301.00', '330.10', '₹534.76', '₹3,505.66'],
    ]);
  });

  describe('with an overall discount', () => {
    /** Kavya's bill: a peel with GST on top, sunscreen priced with it, ₹1,000 off the whole. */
    const peel: InvoiceRecord['items'][number] = {
      ...PEEL_LINE,
      id: 'iitm_peel',
      name: 'Chemical peel',
      qty: 1,
      rate: 3500,
      discountPct: 0,
      discountAmount: 747.86,
      taxableAmount: 2752.14,
      gstAmount: 495.39,
      amount: 3247.53,
    };
    const sunscreen: InvoiceRecord['items'][number] = {
      ...peel,
      id: 'iitm_sunscreen',
      name: 'Sunscreen',
      qty: 2,
      rate: 590,
      isGstInclusive: true,
      discountAmount: 252.14,
      taxableAmount: 786.32,
      gstAmount: 141.54,
      amount: 927.86,
    };
    const kavya = (overrides: Partial<InvoiceRecord> = {}) =>
      peelInvoice({
        items: [peel, sunscreen],
        subtotal: 4680,
        overallDiscount: 1000,
        discountTotal: 1000,
        taxableTotal: 3538.46,
        gstTotal: 636.93,
        total: 4175.39,
        ...overrides,
      });

    it("prints each line's discount as the amount it was given, its share included", () => {
      render(<InvoicePrint {...propsFor(kavya())} />);
      expect(tableRows().slice(1)).toEqual([
        ['Chemical peel', '', '1', '₹3,500.00', '₹747.86', '18.00%', '₹3,247.53'],
        ['Sunscreen', '', '2', '₹1,180.00', '₹252.14', '18.00% incl.', '₹927.86'],
        ['', '₹4,680.00', '1,000.00', '₹636.93', '₹4,175.39'],
      ]);
    });

    it('prints the same on a pharmacy bill', () => {
      render(<InvoicePrint {...propsFor(kavya({ type: 'medical' }))} />);
      expect(tableRows()[2]?.slice(4)).toEqual([
        '₹1,180.00',
        '₹252.14',
        '18.00% incl.',
        '₹927.86',
      ]);
    });

    it('names no GST a line does not have, and a free or fully discounted line as it is', () => {
      const none = { taxableAmount: 0, gstAmount: 0, amount: 0 };
      render(
        <InvoicePrint
          {...propsFor(
            kavya({
              items: [
                { ...sunscreen, id: 'iitm_a', gstPct: 0 },
                { ...peel, ...none, id: 'iitm_b', rate: 0, discountAmount: 0 },
                {
                  ...peel,
                  ...none,
                  id: 'iitm_c',
                  discountPct: 100,
                  discountAmount: 3500,
                },
              ],
            }),
          )}
        />,
      );
      expect(
        tableRows()
          .slice(1, 4)
          .map((row) => row.slice(4)),
      ).toEqual([
        ['₹252.14', '0.00%', '₹927.86'],
        ['₹0.00', '18.00%', '₹0.00'],
        ['₹3,500.00', '18.00%', '₹0.00'],
      ]);
    });

    it('prints a bill without one as before, a GST-inclusive line too', () => {
      render(
        <InvoicePrint
          {...propsFor(
            kavya({
              overallDiscount: 0,
              items: [{ ...sunscreen, discountPct: 10, discountAmount: 118 }],
            }),
          )}
        />,
      );
      expect(tableRows()[1]?.slice(4, 6)).toEqual(['10.00%', '18.00%']);
    });
  });

  it('summarises the payment: the taxable amount and its GST make the bill, what is due after what was paid', () => {
    render(<InvoicePrint {...propsFor()} />);
    const summary = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.invoiceSummary);
    expect(
      within(summary).getByText('Taxable Amount:').nextElementSibling,
    ).toHaveTextContent('₹2,970.90');
    expect(within(summary).getByText('GST:').nextElementSibling).toHaveTextContent(
      '₹534.76',
    );
    expect(
      within(summary).getByText('Bill Amount:').nextElementSibling,
    ).toHaveTextContent('₹3,505.66');
    expect(
      within(summary).getByText('Balance Due:').nextElementSibling,
    ).toHaveTextContent('₹2,505.66');
  });

  it('prints PAID once nothing is due', () => {
    render(
      <InvoicePrint
        {...propsFor(peelInvoice({ paid: 3505.66, due: 0, status: 'paid' }))}
      />,
    );
    expect(field('Status:')).toHaveTextContent('Paid');
    expect(screen.getByText('Balance Due:').nextElementSibling).toHaveTextContent(
      '₹0.00',
    );
  });

  it('prints a bill whose money was all given back as REFUNDED, the refund and its credit note, nothing due (bug 197)', () => {
    render(
      <InvoicePrint
        {...propsFor(peelInvoice({ paid: 0, refunded: 3505.66, due: 0, status: 'paid' }))}
        creditNotes={[1]}
      />,
    );
    expect(field('Status:')).toHaveTextContent('Refunded');
    const summary = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.invoiceSummary);
    expect(within(summary).getByText('Refunded:').nextElementSibling).toHaveTextContent(
      '₹3,505.66',
    );
    expect(
      within(summary).getByText('Credit note:').nextElementSibling,
    ).toHaveTextContent('CN-001');
    expect(
      within(summary).getByText('Balance Due:').nextElementSibling,
    ).toHaveTextContent('₹0.00');
  });

  it('prints a part refund as PART REFUNDED with the amount given back and every credit note', () => {
    render(
      <InvoicePrint
        {...propsFor(
          peelInvoice({ paid: 2505.66, refunded: 1000, due: 0, status: 'paid' }),
        )}
        creditNotes={[1, 12]}
      />,
    );
    expect(field('Status:')).toHaveTextContent('Part refunded');
    const summary = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.invoiceSummary);
    expect(within(summary).getByText('Refunded:').nextElementSibling).toHaveTextContent(
      '₹1,000.00',
    );
    expect(
      within(summary).getByText('Credit notes:').nextElementSibling,
    ).toHaveTextContent('CN-001, CN-012');
  });

  it('prints what came in above a refund, so Bill − Received = Balance and the refund reads inside it', () => {
    // ₹3,505.66 billed and paid, ₹1,000 of it given back: ₹2,505.66 kept, nothing due.
    render(
      <InvoicePrint
        {...propsFor(
          peelInvoice({ paid: 2505.66, refunded: 1000, due: 0, status: 'paid' }),
        )}
        creditNotes={[1]}
      />,
    );
    const summary = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.invoiceSummary);
    const received = within(summary).getByText('Received:');
    expect(received.nextElementSibling).toHaveTextContent('₹3,505.66');
    const refunded = within(summary).getByText('Refunded:');
    // Received sits right above Refunded.
    expect(received.parentElement?.nextElementSibling).toBe(refunded.parentElement);
    expect(
      within(summary).getByText('Balance Due:').nextElementSibling,
    ).toHaveTextContent('₹0.00');
  });

  it('names a return kept as store credit on its own line, the bill still Paid with no refund (MD33)', () => {
    render(
      <InvoicePrint
        {...propsFor(peelInvoice({ paid: 3505.66, due: 0, status: 'paid' }))}
        storeCreditNotes={[9]}
      />,
    );
    expect(field('Status:')).toHaveTextContent('Paid');
    const summary = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.invoiceSummary);
    expect(
      within(summary).getByText('Store credit note:').nextElementSibling,
    ).toHaveTextContent('CN-009');
    expect(within(summary).queryByText('Refunded:')).toBeNull();
    expect(within(summary).queryByText('Received:')).toBeNull();
  });

  it('prints a normal bill with no refund line and no credit note', () => {
    render(
      <InvoicePrint
        {...propsFor(peelInvoice({ paid: 3505.66, due: 0, status: 'paid' }))}
        creditNotes={[]}
      />,
    );
    expect(field('Status:')).toHaveTextContent('Paid');
    expect(screen.queryByText('Refunded:')).not.toBeInTheDocument();
    expect(screen.queryByText('Received:')).not.toBeInTheDocument();
    expect(screen.queryByText(/^Credit notes?:$/)).not.toBeInTheDocument();
  });

  it('prints the Remark as the note, else "No additional notes"', () => {
    const { unmount } = render(
      <InvoicePrint {...propsFor(peelInvoice({ remark: 'Free first visit' }))} />,
    );
    expect(screen.getByText('Free first visit')).toBeInTheDocument();
    unmount();
    render(<InvoicePrint {...propsFor()} />);
    expect(screen.getByText('No additional notes')).toBeInTheDocument();
  });

  it('prints a sale in the Medical form, numbered by the sale (medical.md:137–146)', () => {
    const props = propsFor(
      peelInvoice({
        type: 'medical',
        items: [{ ...PEEL_LINE, name: 'Admosh UV Sunscreen 60g', offeringId: null }],
      }),
    );
    render(<InvoicePrint {...props} sale={{ seq: 983 }} />);
    expect(screen.getByText('Customer Information')).toBeInTheDocument();
    expect(screen.getByText('Sale Details')).toBeInTheDocument();
    expect(field('Sale #:')).toHaveTextContent('S-983');
    expect(screen.getByText('Medicine Items')).toBeInTheDocument();
    const [header, sunscreen] = tableRows();
    expect(header?.[0]).toBe('Medicine Name');
    // The pack size is read from the name, printed upper case (H:4416).
    expect(sunscreen?.slice(0, 2)).toEqual(['Admosh UV Sunscreen 60g', '60g']);
    expect(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.footer)).toHaveTextContent(
      'Thank you for choosing Demo Organization for your medicine needs',
    );
  });

  it('a Medical invoice printed without its sale names the invoice number as one', () => {
    render(
      <InvoicePrint
        {...propsFor(
          peelInvoice({
            type: 'medical',
            items: [{ ...PEEL_LINE, name: 'Admosh UV Sunscreen 60g', offeringId: null }],
          }),
        )}
      />,
    );
    expect(screen.getByText('Sale Details')).toBeInTheDocument();
    expect(field('Invoice #:')).toHaveTextContent('2026-27/0005');
    expect(screen.queryByText('Sale #:')).not.toBeInTheDocument();
  });

  it('prints a line’s description under its name, as written, and nothing for a line without one', () => {
    render(
      <InvoicePrint
        {...propsFor(
          peelInvoice({
            items: [
              {
                ...PEEL_LINE,
                id: 'iitm_a',
                description: 'LHR Axilla 10 sessions =10*550',
              },
              { ...PEEL_LINE, id: 'iitm_b' },
            ],
          }),
        )}
      />,
    );
    const descriptions = screen.getAllByTestId(
      PRINT_TEMPLATE_TEST_IDS.invoiceLineDescription,
    );
    expect(descriptions).toHaveLength(1);
    expect(descriptions[0]).toHaveTextContent('LHR Axilla 10 sessions =10*550');
    expect(descriptions[0]).not.toHaveClass('uppercase');
    expect(tableRows()[1]?.[0]).toBe('Research PeelLHR Axilla 10 sessions =10*550');
  });

  it('prints a description under its line on a pharmacy bill, its HSN in its own column', () => {
    render(
      <InvoicePrint
        {...propsFor(
          peelInvoice({
            type: 'medical',
            items: [
              {
                ...PEEL_LINE,
                id: 'iitm_a',
                name: 'Glycolac Cream',
                offeringId: null,
                packSize: '1*10',
                hsnCode: '30049099',
                description: 'Twice a day after food',
              },
            ],
          }),
        )}
      />,
    );
    const [, glycolac] = tableRows();
    expect(glycolac?.slice(0, 3)).toEqual([
      'Glycolac CreamTwice a day after food',
      '1*10',
      '30049099',
    ]);
  });

  it('prints an HSN column on a pharmacy bill, each line its own code (change-pharmacy-record-fields D3)', () => {
    const line = {
      ...PEEL_LINE,
      name: 'Glycolac Cream',
      offeringId: null,
      packSize: '1*10',
    };
    render(
      <InvoicePrint
        {...propsFor(
          peelInvoice({
            type: 'medical',
            items: [
              { ...line, id: 'iitm_a', hsnCode: '30049099' },
              { ...line, id: 'iitm_b', name: 'Kojic soap', hsnCode: null },
            ],
          }),
        )}
      />,
    );
    const [header, glycolac, soap] = tableRows();
    expect(header?.slice(0, 3)).toEqual(['Medicine Name', 'Pack Size', 'HSN']);
    expect(glycolac?.slice(0, 3)).toEqual(['Glycolac Cream', '1*10', '30049099']);
    expect(soap?.[2]).toBe('');
  });

  it('prints no HSN column on a clinic bill', () => {
    render(<InvoicePrint {...propsFor()} />);
    expect(tableRows()[0]).not.toContain('HSN');
  });

  it('prints a line’s own pack size, else the one in its name', () => {
    render(
      <InvoicePrint
        {...propsFor(
          peelInvoice({
            items: [
              { ...PEEL_LINE, id: 'iitm_a', name: 'Arganlif Hair Serum 50 ml' },
              { ...PEEL_LINE, id: 'iitm_b', name: 'Sunscreen SPF 50 gel 1.5g' },
              { ...PEEL_LINE, id: 'iitm_c', name: 'Kojic soap', packSize: '75 g bar' },
              { ...PEEL_LINE, id: 'iitm_d', name: 'Densyl-AD Shampoo' },
            ],
          }),
        )}
      />,
    );
    expect(
      tableRows()
        .slice(1, 5)
        .map((row) => row[1]),
    ).toEqual(['50 ml', '1.5g', '75 g bar', '']);
  });

  it("prints the clinic's name, the branch phone and its GSTIN (GET /app/branches/my)", () => {
    const props = propsFor();
    render(
      <InvoicePrint
        {...props}
        organization={{ ...props.organization, name: 'Glow Clinic' }}
      />,
    );
    const footer = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.footer);
    expect(footer).toHaveTextContent(
      'Thank you for choosing Glow Clinic for your skin care needs',
    );
    expect(footer).toHaveTextContent(
      'For any queries, please contact us at +91 98000 00000',
    );
    expect(footer).toHaveTextContent('GSTIN 24ABCDE1234F1Z5');
  });

  it('prints no GSTIN for a branch without one', () => {
    const props = propsFor();
    render(
      <InvoicePrint
        {...props}
        branch={props.branch && { ...props.branch, gstNumber: null }}
      />,
    );
    expect(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.footer)).not.toHaveTextContent(
      'GSTIN',
    );
  });

  it('keeps money in standard notation under a compact number preference', () => {
    useLocaleStore.setState({ numberStyle: 'compact' });
    render(<InvoicePrint {...propsFor()} />);
    expect(tableRows()[2]).toEqual(['', '₹3,301.00', '330.10', '₹534.76', '₹3,505.66']);
  });

  it('prints the symbol even for a member who reads money in words: one paper for all', () => {
    useLocaleStore.setState({ currencyDisplay: 'name' });
    render(<InvoicePrint {...propsFor()} />);
    expect(tableRows()[1]?.[3]).toBe('₹3,301.00');
    expect(screen.getByText('Balance Due:').nextElementSibling).toHaveTextContent(
      '₹2,505.66',
    );
    useLocaleStore.setState({ currencyDisplay: 'auto' });
  });

  it('has no axe violations', async () => {
    const { container } = render(<InvoicePrint {...propsFor()} />);
    expect(await axe(container)).toHaveNoViolations();
  });
});

/** The running line every page after the first prints, as its page rules carry it. */
const runningLineOf = (container: HTMLElement) =>
  /@top-left \{ content: "([^"]*)"/.exec(
    container.querySelector('style[data-slot="print-page-rules"]')?.textContent ?? '',
  )?.[1];

describe('InvoicePrint — a bill saved before iteration 18 (160)', () => {
  beforeEach(() => {
    useLocaleStore.setState({ formatLocale: 'en-IN', currencyCode: 'INR' });
  });

  afterEach(() => {
    useLocaleStore.setState({
      formatLocale: 'en-US',
      currencyCode: 'USD',
      numberStyle: 'auto',
    });
  });

  /**
   * The sheet as the drawer builds it (`invoiceSheet`) from a bill read through the real schema:
   * its party from its contact, no live credit notes read (`creditNotes` undefined) and the
   * ledger's refunds — an old bill's refunded money still sits in `paid` with `refunded` 0 (D93).
   */
  function oldBillProps(
    patch: Record<string, unknown>,
    payments: Parameters<typeof invoiceCreditNotes>[0]['payments'] = [],
  ): InvoicePrintProps {
    const invoice = toInvoiceRecord(invoiceWireSchema.parse(invoiceWire(patch)));
    const notes = invoiceCreditNotes({
      refunded: invoice.refunded,
      payments,
      creditNotes: undefined,
    });
    const { sheet } = invoiceDetail(invoice);
    return {
      invoice,
      party: invoicePartyOf(invoice),
      organization: sheet.organization,
      branch: { ...sheet.branch, gstNumber: null },
      creditNotes: notes.refunds,
      storeCreditNotes: notes.storeCredit,
    };
  }

  const OLD_PAID = {
    invoice_date: '2025-03-14',
    paid_amount: 500,
    refunded_amount: 0,
    due_amount: 0,
    payment_status: 'paid',
    is_settled: true,
    remark: null,
    created_by_membership_id: null,
  };

  it('prints a walk-in bill with no contact: the dash in the running line, never "undefined" or "null"', () => {
    const { container } = render(
      <InvoicePrint
        {...oldBillProps({ ...OLD_PAID, contact: null, patient_id: null })}
      />,
    );
    expect(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.invoice)).toBeInTheDocument();
    expect(runningLineOf(container)).toBe('— · 2026-27/0005 · 14/03/2025 (continued)');
    expect(field('Name:')).toHaveTextContent('—');
    expect(field('Phone:')).toHaveTextContent('—');
    expect(screen.getByText('No additional notes')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/undefined|null|NaN/);
  });

  it('names the contact of a bill without a patient file in the running line', () => {
    const { container } = render(
      <InvoicePrint {...oldBillProps({ ...OLD_PAID, patient_id: null })} />,
    );
    const name = screen.getByText('Name:').nextElementSibling?.textContent ?? '';
    expect(name).not.toBe('—');
    expect(runningLineOf(container)).toBe(
      `${name} · 2026-27/0005 · 14/03/2025 (continued)`,
    );
    expect(container.textContent).not.toMatch(/undefined|null|NaN/);
  });

  it('prints no refund and no credit note line while refunded is 0 — even with a refund on the ledger', () => {
    const { container } = render(
      <InvoicePrint
        {...oldBillProps(OLD_PAID, [
          {
            id: 'pay_oldrefund0000000000000',
            kind: 'refund',
            creditNoteSeq: 3,
            reversedByPaymentId: null,
          },
        ])}
      />,
    );
    expect(screen.queryByText('Refunded:')).toBeNull();
    expect(screen.queryByText('Received:')).toBeNull();
    expect(screen.queryByText(/Credit notes?:/)).toBeNull();
    expect(screen.queryByText(/Store credit notes?:/)).toBeNull();
    expect(container.textContent).not.toMatch(/CN-/);
    expect(container.textContent).not.toMatch(/undefined|null|NaN/);
  });
});
