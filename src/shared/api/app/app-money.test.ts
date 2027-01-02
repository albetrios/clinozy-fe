import { afterEach, describe, expect, it } from 'vitest';

import {
  balanceOf as billBalance,
  belowFloor,
  discountableSubtotal,
  invoiceBalance,
  invoiceLineAmounts,
  invoicePaid,
  invoiceTotals,
  overallDiscountPercent,
  purchaseLineAmount,
  purchaseLineArrived,
  purchaseOrderDue,
  purchaseOrderTotal,
} from '@/shared/api/app/app-money.ts';
import type { InvoiceItem, Payment } from '@/shared/api/app/app-schema.ts';
import {
  appFixtures,
  resetAppFixtures,
} from '@/shared/api/app/fixtures/world.fixtures.ts';

const item = (overrides: Partial<InvoiceItem> = {}): InvoiceItem => ({
  offeringId: null,
  medicineId: null,
  name: 'Chemical peel',
  packSize: null,
  qty: 1,
  rate: 350_000,
  discountPct: 0,
  gstPct: 0,
  batchNo: null,
  ...overrides,
});

const payment = (overrides: Partial<Payment>): Payment =>
  ({
    invoiceId: 'invoice-a',
    direction: 'received',
    kind: 'receipt',
    amount: 0,
    deletedAt: null,
    ...overrides,
  }) as Payment;

describe('invoiceLineAmounts', () => {
  it('takes the discount off the base and charges GST on the rest', () => {
    expect(
      invoiceLineAmounts(item({ qty: 1, rate: 350_000, discountPct: 10, gstPct: 18 })),
    ).toEqual({ base: 350_000, discount: 35_000, gst: 56_700, net: 371_700 });
  });

  it('multiplies the rate by the quantity', () => {
    expect(invoiceLineAmounts(item({ qty: 8, rate: 12_000, gstPct: 12 }))).toEqual({
      base: 96_000,
      discount: 0,
      gst: 11_520,
      net: 107_520,
    });
  });
});

describe('invoiceTotals', () => {
  it('sums the lines and takes the overall discount off the bill', () => {
    expect(
      invoiceTotals({
        items: [
          item({ qty: 2, rate: 65_000, gstPct: 18 }),
          item({ rate: 300_000, discountPct: 5 }),
        ],
        overallDiscount: 5_000,
      }),
    ).toEqual({
      subtotal: 430_000,
      lineDiscount: 15_000,
      gst: 23_400,
      lineNet: 438_400,
      overallDiscount: 5_000,
      bill: 433_400,
    });
  });

  it('rounds the bill once, to the paisa', () => {
    const totals = invoiceTotals({
      items: [item({ rate: 333, gstPct: 18 }), item({ rate: 333, gstPct: 18 })],
      overallDiscount: 0,
    });
    expect(totals.gst).toBeCloseTo(119.88);
    expect(totals.bill).toBe(786);
  });

  it('never bills below zero', () => {
    expect(
      invoiceTotals({
        items: [item({ rate: 10_000, discountPct: 50 })],
        overallDiscount: 9_000,
      }).bill,
    ).toBe(0);
  });

  it('bills nothing for an invoice without lines', () => {
    expect(invoiceTotals({ items: [], overallDiscount: 0 }).bill).toBe(0);
  });
});

describe('invoicePaid', () => {
  it('counts receipts less refunds against the invoice only', () => {
    expect(
      invoicePaid('invoice-a', [
        payment({ amount: 60_000 }),
        payment({ amount: 40_000 }),
        payment({ direction: 'paid', kind: 'refund', amount: 10_000 }),
        payment({ invoiceId: 'invoice-b', amount: 99_000 }),
        payment({ invoiceId: null, direction: 'paid', kind: 'expense', amount: 5_000 }),
      ]),
    ).toBe(90_000);
  });

  it('ignores a deleted ledger entry', () => {
    expect(
      invoicePaid('invoice-a', [
        payment({ amount: 60_000, deletedAt: '2026-09-30T05:00:00.000Z' }),
      ]),
    ).toBe(0);
  });
});

describe('invoiceBalance', () => {
  const invoice = {
    id: 'invoice-a',
    items: [item({ rate: 100_000 })],
    overallDiscount: 0,
  };

  it('is unpaid with nothing received', () => {
    expect(invoiceBalance(invoice, [])).toEqual({
      bill: 100_000,
      paid: 0,
      due: 100_000,
      status: 'unpaid',
    });
  });

  it('is partly paid with something received', () => {
    expect(invoiceBalance(invoice, [payment({ amount: 40_000 })])).toMatchObject({
      due: 60_000,
      status: 'partial',
    });
  });

  it('is paid when nothing is due, and never owes below zero', () => {
    expect(invoiceBalance(invoice, [payment({ amount: 120_000 })])).toMatchObject({
      due: 0,
      status: 'paid',
    });
  });

  it('is paid when the bill is zero', () => {
    expect(invoiceBalance({ ...invoice, items: [item({ rate: 0 })] }, []).status).toBe(
      'paid',
    );
  });
});

describe('the fixture world', () => {
  afterEach(() => resetAppFixtures());

  const balanceOf = (seq: number) => {
    const invoice = appFixtures.invoices.snapshot().find((row) => row.seq === seq);
    if (!invoice) throw new Error(`invoice #${seq}`);
    return invoiceBalance(invoice, appFixtures.payments.snapshot());
  };

  it('reads the seeded dues (PY_INV, H:3613–3622)', () => {
    // INV-772: Corn Removal at ₹1,000, ₹400 paid.
    expect(balanceOf(772)).toEqual({
      bill: 100_000,
      paid: 40_000,
      due: 60_000,
      status: 'partial',
    });
    expect(balanceOf(787)).toMatchObject({ bill: 480_000, status: 'unpaid' });
    expect(balanceOf(781)).toMatchObject({ bill: 765_000, due: 0, status: 'paid' });
  });
});

describe('the invoice drawer’s figures (KICKOFF §6.9)', () => {
  // ₹4,800 + ₹2,500 × 2, 10% off the second line, 18% GST on both.
  const lines = [
    item({ rate: 480_000, gstPct: 18 }),
    item({ qty: 2, rate: 250_000, discountPct: 10, gstPct: 18 }),
  ];

  it('takes the overall percent off the subtotal after line discounts, before tax (Q-G7)', () => {
    // ₹9,800 − ₹500 of line discount = ₹9,300.
    expect(discountableSubtotal(lines)).toBe(930_000);
    // 5% of ₹9,300 is ₹465 — not of the ₹10,974 after GST, as the prototype did (H:3632).
    const totals = invoiceTotals({ items: lines, overallDiscount: 46_500 });
    // ₹9,300 + ₹1,674 GST − ₹465.
    expect(totals.bill).toBe(1_050_900);
  });

  it('reads a stored overall discount back as the drawer’s percent', () => {
    expect(overallDiscountPercent(lines, 46_500)).toBe(5);
    expect(overallDiscountPercent([item({ rate: 30_000 })], 1_000)).toBeCloseTo(3.33, 2);
    expect(overallDiscountPercent([], 1_000)).toBe(0);
  });

  it('flags a Final below its floor, half a rupee of rounding allowed', () => {
    // LHR Full Face · B4G7 — ₹4,800, lowest price ₹4,000.
    const floor = 400_000;
    // 16% off: ₹4,032. 17% off: ₹3,984.
    expect(belowFloor(item({ rate: 480_000, discountPct: 16 }), floor)).toBe(false);
    expect(belowFloor(item({ rate: 480_000, discountPct: 17 }), floor)).toBe(true);
    expect(
      belowFloor(
        item({
          rate: 480_000,
          // ₹3,999.60
          discountPct: 16.675,
        }),
        floor,
      ),
    ).toBe(false);
    expect(belowFloor(item({ rate: 480_000, discountPct: 90 }), null)).toBe(false);
  });

  it('weighs a draft bill against what is paid: due, and Paid / Partly paid / Due (H:3633)', () => {
    expect(billBalance(32_400, 32_400)).toEqual({
      bill: 32_400,
      paid: 32_400,
      due: 0,
      status: 'paid',
    });
    expect(billBalance(32_400, 10_000)).toMatchObject({ due: 22_400, status: 'partial' });
    expect(billBalance(32_400, 0)).toMatchObject({ due: 32_400, status: 'unpaid' });
    expect(billBalance(0, 0).status).toBe('paid');
  });
});

describe('a Medical purchase order’s bill and due (S:830)', () => {
  // 4 × ₹529 and 10 + 2 free × ₹212.
  const items = [
    { qty: 4, free: 0, rate: 52_900 },
    { qty: 10, free: 2, rate: 21_200 },
  ];

  it('bills qty × rate — free units cost nothing', () => {
    expect(purchaseLineAmount({ qty: 10, rate: 21_200 })).toBe(212_000);
    expect(purchaseOrderTotal({ stage: 'received', items })).toBe(423_600);
    expect(purchaseOrderTotal({ stage: 'received', items: [] })).toBe(0);
  });

  it('bills only what came once received — the server’s amount kept on a line that never came is not (bug 212)', () => {
    // PO #6: Adaferin came 6 of 10 (the server's ₹600), Candid never came (it keeps its ordered
    // ₹1,500), Cetaphil came in full — the server's total is ₹1,600.
    const six = [
      { qty: 6, rate: 10_000, amount: 60_000, received: true },
      { qty: 10, rate: 15_000, amount: 150_000, received: false },
      { qty: 5, rate: 20_000, amount: 100_000, received: true },
    ];
    const [, candid] = six;
    expect(purchaseLineArrived(candid ?? six[0], 'paid')).toBe(false);
    expect(purchaseOrderTotal({ stage: 'paid', items: six })).toBe(160_000);
    expect(purchaseOrderTotal({ stage: 'received', items: six })).toBe(160_000);
    expect(purchaseOrderDue({ stage: 'received', items: six, paid: 90_400 })).toBe(
      69_600,
    );
    // An order not received yet bills what was ordered — no line has come, none is left out.
    const ordered = six.map((line) => ({ ...line, received: false }));
    expect(purchaseLineArrived(candid ?? six[0], 'ordered')).toBe(true);
    expect(purchaseOrderTotal({ stage: 'ordered', items: ordered })).toBe(310_000);
  });

  it('owes only on a received order, never below zero', () => {
    expect(purchaseOrderDue({ stage: 'received', items, paid: 120_000 })).toBe(303_600);
    expect(purchaseOrderDue({ stage: 'received', items, paid: 500_000 })).toBe(0);
    // Not billed yet; settled.
    expect(purchaseOrderDue({ stage: 'ordered', items, paid: 0 })).toBe(0);
    expect(purchaseOrderDue({ stage: 'paid', items, paid: 120_000 })).toBe(0);
  });
});
