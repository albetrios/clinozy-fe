import { describe, expect, it } from 'vitest';

import { paidSaleRow, TEST_SALE_INVOICE_ITEM_ID } from '@/tests/utils/medical-doubles.ts';

import type { SaleLine, SaleReturn } from '../../../shared/medical-contracts.ts';
import {
  everythingBack,
  lineRefunds,
  linesBack,
  nothingToRefund,
  returnAmount,
  saleReturnFormOf,
  saleReturnInputOf,
} from './sale-return-form.ts';

const BEYOLAIC_LINE = 'iitm_beyolaic000000000000';
const GLYCOLAC_LINE = TEST_SALE_INVOICE_ITEM_ID;

/** A sold line as the API answers it. */
const line = (patch: Partial<SaleLine>): SaleLine => ({
  invoiceItemId: GLYCOLAC_LINE,
  medicineId: 'med_glycolac0000000000000',
  name: 'Glycolac Cream',
  qty: 2,
  batchNo: '026-312',
  expiry: '11/26',
  rate: 162,
  discountPct: 0,
  amount: 324,
  returnedQty: 0,
  ...patch,
});

/** One earlier return, by line: what came back and what it gave back, rupees. */
const returnOf = (invoiceItemId: string, qty: number, amount: number): SaleReturn => ({
  id: 'msrt_back00000000000000000',
  reason: 'unused',
  refundMode: 'cash',
  note: null,
  amount,
  creditNoteId: 'icn_back00000000000000000',
  pendingCreditId: null,
  items: [{ invoiceItemId, qty, amount, restocked: true }],
  returnedById: null,
  at: '2026-10-10T04:30:00.000Z',
});

/** 1 × Beyolaic (₹239) and 2 × Glycolac (₹162 each), one Glycolac back already. */
const SALE = paidSaleRow({
  returns: [returnOf(GLYCOLAC_LINE, 1, 162)],
  lines: [
    line({
      invoiceItemId: BEYOLAIC_LINE,
      name: 'Beyolaic Cream',
      qty: 1,
      batchNo: 'ADE25510',
      amount: 239,
    }),
    line({ returnedQty: 1 }),
  ],
});

describe('Return from patient’s form (medical.md:283–295)', () => {
  it('opens on each line still out — the server’s count back taken off — Unused, in Cash', () => {
    const form = saleReturnFormOf(SALE);
    expect(form.reason).toBe('unused');
    expect(form.mode).toBe('cash');
    expect(
      form.lines.map((entry) => [
        entry.name,
        entry.sold,
        entry.returned,
        entry.amount,
        entry.givenBack,
        entry.qty,
      ]),
    ).toEqual([
      ['Beyolaic Cream', 1, 0, 23_900, 0, 0],
      ['Glycolac Cream', 1, 1, 32_400, 16_200, 0],
    ]);
  });

  it('drops a line already all back', () => {
    const form = saleReturnFormOf({
      returns: [],
      lines: [line({ returnedQty: 2 }), line({ invoiceItemId: BEYOLAIC_LINE, qty: 1 })],
    });
    expect(form.lines.map((entry) => entry.invoiceItemId)).toEqual([BEYOLAIC_LINE]);
  });

  it('prices what comes back in paise, and "Return everything" fills every line', () => {
    const form = saleReturnFormOf(SALE);
    expect(returnAmount(form)).toBe(0);
    expect(linesBack(form.lines)).toHaveLength(0);
    const all = everythingBack(form.lines);
    expect(all.map((entry) => entry.qty)).toEqual([1, 1]);
    expect(returnAmount({ ...form, lines: all })).toBe(23_900 + 16_200);
  });

  /** The refunds of returning a line's packs one at a time, paise. */
  const oneByOne = (qty: number, rupees: number) => {
    const returns: SaleReturn[] = [];
    return Array.from({ length: qty }, (_, back) => {
      const form = saleReturnFormOf({
        lines: [line({ qty, amount: rupees, returnedQty: back })],
        returns,
      });
      const refund = returnAmount({
        ...form,
        lines: form.lines.map((entry) => ({ ...entry, qty: 1 })),
      });
      returns.push(returnOf(GLYCOLAC_LINE, 1, refund / 100));
      return refund;
    });
  };

  it('returned one at a time, a line gives back exactly what it cost (bug 53)', () => {
    expect(oneByOne(2, 60.03)).toEqual([3002, 3001]);
    expect(oneByOne(3, 90.04)).toEqual([3001, 3002, 3001]);
    expect(oneByOne(7, 100).reduce((sum, paise) => sum + paise, 0)).toBe(10_000);
  });

  it('takes what an older return gave back too much off the rest of the sale, never below 0', () => {
    // Two packs of ₹60.03, each rounded alone before: 30.02 + 30.02, one paisa over the line.
    const sale = {
      lines: [
        line({ qty: 2, amount: 60.03, returnedQty: 2 }),
        line({ invoiceItemId: BEYOLAIC_LINE, qty: 1, amount: 100 }),
      ],
      returns: [returnOf(GLYCOLAC_LINE, 1, 30.02), returnOf(GLYCOLAC_LINE, 1, 30.02)],
    };
    const form = saleReturnFormOf(sale);
    expect(form.settled).toBe(-1);
    expect(lineRefunds(form)).toEqual([0]);
    expect(lineRefunds({ ...form, lines: everythingBack(form.lines) })).toEqual([9999]);

    // More over than the first line back is worth: the rest comes off the next one.
    const [only] = form.lines;
    if (!only) throw new Error('expected the line');
    const cheap = { ...only, amount: 2, qty: 1 };
    expect(lineRefunds({ lines: [cheap, { ...only, qty: 1 }], settled: -5 })).toEqual([
      0, 9997,
    ]);
    expect(lineRefunds({ lines: [cheap], settled: -5 })).toEqual([0]);
    // What an older return gave back too little is not paid here.
    expect(lineRefunds({ lines: [{ ...only, qty: 1 }], settled: 3 })).toEqual([10_000]);
  });

  it('leaves a line with packs still out to settle its own rounding, so nothing is short', () => {
    // One of three packs gave a paisa too much (30.02 of 30.01); two are still with the customer.
    const form = saleReturnFormOf({
      lines: [
        line({ qty: 3, amount: 90.04, returnedQty: 1 }),
        line({ invoiceItemId: BEYOLAIC_LINE, qty: 1, amount: 100 }),
      ],
      returns: [returnOf(GLYCOLAC_LINE, 1, 30.02)],
    });
    const [three, other] = form.lines;
    if (!three || !other) throw new Error('expected both lines');
    expect(lineRefunds({ ...form, lines: [three, { ...other, qty: 1 }] })).toEqual([
      0, 10_000,
    ]);
    expect(lineRefunds({ ...form, lines: [{ ...three, qty: 2 }, other] })).toEqual([
      6002, 0,
    ]);
  });

  it('knows packs given free, and sends them as Cash whatever was picked (bug 65)', () => {
    const form = saleReturnFormOf({
      lines: [line({ qty: 1, amount: 0 }), line({ invoiceItemId: BEYOLAIC_LINE })],
      returns: [],
    });
    const [free, paid] = form.lines;
    if (!(free && paid)) throw new Error('expected two lines');
    expect(nothingToRefund(form)).toBe(false);
    const alone = [{ ...free, qty: 1 }, paid];
    expect(nothingToRefund({ ...form, lines: alone })).toBe(true);
    expect(saleReturnInputOf({ ...form, lines: alone, mode: 'credit' }).mode).toBe(
      'cash',
    );
    expect(nothingToRefund({ ...form, lines: everythingBack(form.lines) })).toBe(false);
  });

  it('sends only the lines coming back, by their invoice line — store credit too (MD33)', () => {
    const [beyolaic, glycolac] = saleReturnFormOf(SALE).lines;
    if (!(beyolaic && glycolac)) throw new Error('expected two lines');
    expect(
      saleReturnInputOf({
        lines: [beyolaic, { ...glycolac, qty: 1 }],
        settled: 0,
        reason: 'damaged',
        mode: 'credit',
      }),
    ).toEqual({
      lines: [{ invoiceItemId: GLYCOLAC_LINE, qty: 1 }],
      reason: 'damaged',
      mode: 'credit',
      note: null,
    });
  });
});
