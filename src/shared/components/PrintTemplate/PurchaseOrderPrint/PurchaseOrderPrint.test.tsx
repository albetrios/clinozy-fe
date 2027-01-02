import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import { paiseOfRupees } from '@/lib/number-text.ts';
import {
  purchaseOrderWire,
  toPurchaseOrderRow,
} from '@/pages/organization/$organizationSlug/medical/shared/medical-contracts.ts';
import { PRINT_TEMPLATE_TEST_IDS } from '@/shared/components/PrintTemplate/print-template.constants.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';

import {
  PurchaseOrderPrint,
  type PurchaseOrderPrintProps,
} from './PurchaseOrderPrint.tsx';

type PrintedOrder = PurchaseOrderPrintProps['order'];
type PrintedLine = PrintedOrder['items'][number];

/** One line as the sheet takes it — the rate in paise — not yet received. */
const line = (
  medicineId: string,
  qty: number,
  free: number,
  rate: number,
): PrintedLine => ({
  medicineId,
  qty,
  free,
  rate,
  batchNo: null,
  expiry: null,
  received: false,
});

/** The medicines the orders below buy, by id. */
const MEDICINE_NAMES: Readonly<Record<string, string>> = {
  med_ascorbic0000000000000: 'Ascorbic Serum',
  med_eberconaz000000000000: 'Eberconazole Cream',
  med_sunscreen000000000000: 'Sunscreen SPF 50',
  med_clonixlot000000000000: 'Clonix-B Lotion',
};

/**
 * The orders as the Purchase order view passes them: PO #431 (received, unpaid — ₹2,980) to
 * Shree Ramdev Medical Agency, and PO #428 (paid ₹1,200 of ₹1,296 — it owes nothing, H:5421) to
 * Akshar Medicines.
 */
const ORDERS: Readonly<
  Record<number, { order: PrintedOrder; supplier: string; phone: string }>
> = {
  431: {
    order: {
      seq: 431,
      date: '2026-09-25',
      stage: 'received',
      supplierBillNo: '1631',
      items: [
        {
          ...line('med_ascorbic0000000000000', 5, 0, 18_200),
          batchNo: 'ASC002',
          expiry: '12/27',
          received: true,
        },
        { ...line('med_eberconaz000000000000', 3, 1, 69_000), received: true },
      ],
      paid: 0,
    },
    supplier: 'Shree Ramdev Medical Agency',
    phone: '+918866672532',
  },
  428: {
    order: {
      seq: 428,
      date: '2026-09-22',
      stage: 'paid',
      supplierBillNo: '25420',
      items: [
        { ...line('med_sunscreen000000000000', 5, 0, 12_300), received: true },
        { ...line('med_clonixlot000000000000', 3, 0, 22_700), received: true },
      ],
      paid: 120_000,
    },
    supplier: 'Akshar Medicines',
    phone: '+919904765865',
  },
};

/** The records behind one printed order, as the Purchase order view passes them. */
function propsFor(
  seq: number,
  overrides: Partial<PrintedOrder> = {},
): PurchaseOrderPrintProps {
  const found = ORDERS[seq];
  if (!found) throw new Error(`purchase order #${seq}`);
  const order = { ...found.order, ...overrides };
  return {
    order,
    itemNames: order.items.map((item) => MEDICINE_NAMES[item.medicineId] ?? ''),
    supplier: { name: found.supplier, phone: found.phone, gstNumber: '24AJPPG5277K1ZR' },
    organization: { name: 'Cresence Skin', specialties: ['skin'], currency: 'INR' },
    branch: { phone: '+917490020099', gstNumber: '24AAKFC4821M1Z6' },
  };
}

const field = (label: string) => screen.getByText(label).nextElementSibling;

/** Each row of the items table as its cells' text. */
function tableRows() {
  return within(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.purchaseOrderItems))
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
}

/** A Payment Summary figure by its label. */
const summaryValue = (label: string) =>
  within(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.purchaseOrderSummary)).getByText(
    label,
  ).nextElementSibling;

describe('PurchaseOrderPrint (Q-M7)', () => {
  beforeEach(() => {
    // On the prototype's own day, so every seed carries the prototype's dates.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-27T06:30:00Z'));
    useLocaleStore.setState({ formatLocale: 'en-IN', currencyCode: 'INR' });
  });

  afterEach(() => {
    vi.useRealTimers();
    useLocaleStore.setState({
      formatLocale: 'en-US',
      currencyCode: 'USD',
      numberStyle: 'auto',
    });
  });

  it('prints the supplier and the order’s details', async () => {
    const props = propsFor(428);
    const { container } = render(<PurchaseOrderPrint {...props} />);
    expect(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.purchaseOrder)).toBeInTheDocument();
    expect(screen.getByText('Supplier Information')).toBeInTheDocument();
    expect(screen.getByText('Order Details')).toBeInTheDocument();
    expect(field('Name:')).toHaveTextContent(props.supplier.name);
    expect(field('Name:')).toHaveClass('uppercase', 'font-bold');
    expect(field('Phone:')).toHaveTextContent(
      props.supplier.phone ? props.supplier.phone.slice(1) : '—',
    );
    expect(field('GSTIN:')).toHaveTextContent(props.supplier.gstNumber ?? '—');
    expect(field('Order Date:')).toHaveTextContent('22/09/2026');
    expect(field('Purchase Order:')).toHaveTextContent('PO #428');
    expect(field('Invoice No.:')).toHaveTextContent('25420');
    expect(field('Status:')).toHaveTextContent('Paid');
    expect(field('Status:')).toHaveClass('uppercase');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('prints each line — batch and expiry as received — and the totals (S:830)', () => {
    const props = propsFor(431, {
      items: [
        {
          medicineId: 'med_ascorbic0000000000000',
          qty: 5,
          free: 0,
          rate: 18_200,
          batchNo: 'ASC002',
          expiry: '12/27',
          received: true,
        },
        {
          medicineId: 'med_eberconaz000000000000',
          qty: 3,
          free: 1,
          rate: 69_000,
          batchNo: null,
          expiry: null,
          received: true,
        },
      ],
    });
    render(<PurchaseOrderPrint {...props} />);
    const [first, second] = props.itemNames;
    expect(tableRows()).toEqual([
      ['Medicine Name', 'Batch', 'Expiry', 'Qty', 'Free', 'Rate', 'Amount'],
      [first, 'ASC002', '12/27', '5', '0', '₹182.00', '₹910.00'],
      [second, '—', '—', '3', '1', '₹690.00', '₹2,070.00'],
      ['', '8', '1', '', '₹2,980.00'],
    ]);
  });

  it('summarises the bill: total, paid and what is still due', () => {
    // #431 is received and unpaid; #428 is paid — it owes nothing (H:5421).
    const { unmount } = render(<PurchaseOrderPrint {...propsFor(431)} />);
    expect(summaryValue('Total Amount:')).toHaveTextContent('₹2,980.00');
    expect(summaryValue('Paid:')).toHaveTextContent('₹0.00');
    expect(summaryValue('Balance Due:')).toHaveTextContent('₹2,980.00');
    expect(field('Status:')).toHaveTextContent('Received');
    unmount();

    render(<PurchaseOrderPrint {...propsFor(428)} />);
    expect(summaryValue('Total Amount:')).toHaveTextContent('₹1,296.00');
    expect(summaryValue('Paid:')).toHaveTextContent('₹1,200.00');
    expect(summaryValue('Balance Due:')).toHaveTextContent('₹0.00');
  });

  it('prints the supplier’s credits that set off part of the bill (MD11)', () => {
    // #428 paid ₹1,200 and its ₹96 rest was a credit; #431 owes ₹2,980 less a ₹500 credit.
    const { unmount } = render(
      <PurchaseOrderPrint {...propsFor(428, { credited: 9_600 })} />,
    );
    expect(summaryValue('Supplier credits:')).toHaveTextContent('₹96.00');
    expect(summaryValue('Balance Due:')).toHaveTextContent('₹0.00');
    unmount();

    render(<PurchaseOrderPrint {...propsFor(431, { credited: 50_000 })} />);
    expect(summaryValue('Supplier credits:')).toHaveTextContent('₹500.00');
    expect(summaryValue('Balance Due:')).toHaveTextContent('₹2,480.00');
  });

  it('prints what came: a line that never came reads "Did not arrive" at ₹0, the rest add up to the server’s total (bug 212)', () => {
    // The server's amounts: the short line's is what came (3 of 5 → ₹546), the missing one keeps
    // its ordered ₹2,070 but is not on the bill.
    const props = propsFor(428, {
      credited: 4_600,
      paid: 50_000,
      items: [
        {
          ...line('med_ascorbic0000000000000', 3, 0, 18_200),
          amount: 54_600,
          batchNo: 'ASC002',
          expiry: '12/27',
          received: true,
        },
        { ...line('med_eberconaz000000000000', 3, 1, 69_000), amount: 207_000 },
      ],
    });
    render(<PurchaseOrderPrint {...props} />);
    const [first, second] = props.itemNames;
    expect(tableRows()).toEqual([
      ['Medicine Name', 'Batch', 'Expiry', 'Qty', 'Free', 'Rate', 'Amount'],
      [first, 'ASC002', '12/27', '3', '0', '₹182.00', '₹546.00'],
      [`${second}Did not arrive`, '—', '—', '0', '0', '₹690.00', '₹0.00'],
      ['', '3', '0', '', '₹546.00'],
    ]);
    // Paid ₹500 + ₹46 in credits settles the ₹546 that came.
    expect(summaryValue('Total Amount:')).toHaveTextContent('₹546.00');
    expect(summaryValue('Paid:')).toHaveTextContent('₹500.00');
    expect(summaryValue('Supplier credits:')).toHaveTextContent('₹46.00');
    expect(summaryValue('Balance Due:')).toHaveTextContent('₹0.00');
  });

  it('an order not received yet prints what was ordered, every line billed', () => {
    const props = propsFor(431, {
      stage: 'ordered',
      items: [
        line('med_ascorbic0000000000000', 5, 0, 18_200),
        line('med_eberconaz000000000000', 3, 1, 69_000),
      ],
    });
    render(<PurchaseOrderPrint {...props} />);
    expect(screen.queryByText('Did not arrive')).toBeNull();
    expect(tableRows().at(-1)).toEqual(['', '8', '1', '', '₹2,980.00']);
    expect(summaryValue('Total Amount:')).toHaveTextContent('₹2,980.00');
  });

  it('prints the order’s note, a long one wrapping inside its box (bug 215)', () => {
    const note = `30 DAYS DUE. ${'Deliver the rest before the month ends; '.repeat(12)}`;
    render(<PurchaseOrderPrint {...propsFor(428, { note })} />);
    const printed = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.purchaseOrderNote);
    expect(printed).toHaveTextContent(note.trim());
    expect(printed).toHaveClass('wrap-anywhere', 'whitespace-pre-line');
    expect(screen.queryByText('No additional notes')).toBeNull();
  });

  it('notes nothing, and signs off from the clinic, not to a patient', () => {
    const props = propsFor(428);
    const { unmount } = render(<PurchaseOrderPrint {...props} />);
    expect(screen.getByText('No additional notes')).toBeInTheDocument();
    unmount();
    // A blank note is no note.
    render(<PurchaseOrderPrint {...propsFor(428, { note: '   ' })} />);
    expect(screen.getByText('No additional notes')).toBeInTheDocument();
    const footer = screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.footer);
    expect(footer).toHaveTextContent(`Purchase order from ${props.organization.name}`);
    expect(footer).not.toHaveTextContent('Thank you');
  });
});

/** The running line every page after the first prints, as its page rules carry it. */
const runningLineOf = (container: HTMLElement) =>
  /@top-left \{ content: "([^"]*)"/.exec(
    container.querySelector('style[data-slot="print-page-rules"]')?.textContent ?? '',
  )?.[1];

/** One line of an old order as `GET /app/medical-purchase-orders/:id` answers it. */
const oldLineWire = (lineNumber: number, medicineName: string, rate: number) => ({
  id: `mpoi_old${lineNumber}00000000000000000`,
  line_number: lineNumber,
  medicine_id: `med_old${lineNumber}000000000000000000`,
  medicine_name: medicineName,
  quantity: 2,
  free_quantity: 0,
  rate,
  mrp: null,
  amount: rate * 2,
  gst_percent: 12,
  is_gst_inclusive: true,
  taxable_amount: (rate * 2) / 1.12,
  gst_amount: rate * 2 - (rate * 2) / 1.12,
  // Written before Receive goods ticked lines and counted what came.
  is_received: null,
  received_quantity: null,
  received_free_quantity: null,
  is_short: null,
  batch_number: null,
  expiry_month: null,
});

/**
 * A received order saved before iteration 18, read through the real schema and handed to the
 * sheet the way the Purchase order view does (`purchaseOrderPrintOf`): no note (`null`), lines
 * with no received flag or counts, a supplier kept with a blank name, no phone and no GSTIN.
 */
function oldOrderProps(): PurchaseOrderPrintProps {
  const order = toPurchaseOrderRow(
    purchaseOrderWire.parse({
      id: 'mpo_old0000000000000000000',
      purchase_order_number: 212,
      supplier: {
        id: 'sup_old0000000000000000000',
        name: '',
        phone: null,
        gst_number: null,
      },
      supplier_bill_number: null,
      order_date: '2025-03-14',
      stage: 'received',
      received_at: '2025-03-16T06:30:00.000Z',
      note: null,
      items: [
        oldLineWire(1, 'Ascorbic Serum', 182),
        oldLineWire(2, 'Clonix-B Lotion', 227),
      ],
      item_count: 2,
      short_line_count: 0,
      free_count: 0,
      total: 818,
      taxable_total: 730.36,
      gst_total: 87.64,
      paid_amount: 0,
      credited_amount: 0,
      due_amount: 818,
      payment_status: 'unpaid',
      created_at: '2025-03-14T06:30:00.000Z',
      updated_at: '2025-03-16T06:30:00.000Z',
      deleted_at: null,
      delete_reason: null,
      delete_note: null,
    }),
  );
  return {
    order: {
      seq: order.seq,
      date: order.date,
      stage: order.stage,
      supplierBillNo: order.supplierBillNo,
      items: order.lines.map((item) => ({
        medicineId: item.medicineId,
        qty: item.receivedQty ?? item.qty,
        free: item.receivedFree ?? item.free,
        rate: paiseOfRupees(item.rate),
        amount: paiseOfRupees(item.amount),
        batchNo: item.batchNo,
        expiry: item.expiry,
        received: item.received !== false,
      })),
      paid: paiseOfRupees(order.paid),
      credited: paiseOfRupees(order.credited),
      note: order.note,
    },
    itemNames: order.lines.map((item) => item.medicineName),
    supplier: {
      name: order.supplier.name,
      phone: order.supplier.phone,
      gstNumber: order.supplier.gstNumber,
    },
    organization: { name: 'Cresence Skin', specialties: ['skin'], currency: 'INR' },
    branch: { phone: '+917490020099', gstNumber: null },
  };
}

describe('PurchaseOrderPrint — an order saved before iteration 18 (160, 215)', () => {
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

  it('prints it whole: the dash for the blank supplier in the running line, never "undefined" or "null"', () => {
    const { container } = render(<PurchaseOrderPrint {...oldOrderProps()} />);
    expect(screen.getByTestId(PRINT_TEMPLATE_TEST_IDS.purchaseOrder)).toBeInTheDocument();
    expect(runningLineOf(container)).toBe('— · PO #212 · 14/03/2025 (continued)');
    expect(field('Name:')).toHaveTextContent('—');
    expect(container.textContent).not.toMatch(/undefined|null|NaN/);
  });

  it('prints "No additional notes" for a note the server keeps as null (bug 215)', () => {
    const props = oldOrderProps();
    expect(props.order.note).toBeNull();
    render(<PurchaseOrderPrint {...props} />);
    expect(screen.getByText('No additional notes')).toBeInTheDocument();
    expect(screen.queryByTestId(PRINT_TEMPLATE_TEST_IDS.purchaseOrderNote)).toBeNull();
  });

  it('prints lines with no received flag as having come, at their amounts', () => {
    const { container } = render(<PurchaseOrderPrint {...oldOrderProps()} />);
    expect(screen.queryByText('Did not arrive')).toBeNull();
    const rows = tableRows();
    expect(rows[1]?.[0]).toBe('Ascorbic Serum');
    expect(rows[2]?.[0]).toBe('Clonix-B Lotion');
    expect(rows.at(-1)?.at(-1)).toBe('₹818.00');
    expect(container.textContent).not.toMatch(/undefined|null|NaN/);
  });
});
