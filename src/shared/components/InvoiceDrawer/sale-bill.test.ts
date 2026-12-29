import { describe, expect, it } from 'vitest';

import { medicineRow } from '@/tests/utils/medical-doubles.ts';

import { blankLine, type InvoiceLineForm } from './invoice-form.ts';
import {
  type InvoiceCatalogItem,
  lineFromCatalog,
  medicineCatalogItem,
} from './invoice-lines.ts';
import {
  discountForPacksFinal,
  packsByRate,
  packsFinal,
  rowPacks,
  saleItemsOf,
  saleTotals,
} from './sale-bill.ts';

/** A medicine's batches in the order a sale draws them: how many, and the MRP printed on each. */
function medicine(
  batches: readonly { qty: number; mrp: number | null; expired?: boolean }[],
  overrides: { mrp?: number; unitsPerPack?: number } = {},
): InvoiceCatalogItem {
  return medicineCatalogItem(
    medicineRow({
      mrp: 100,
      ...overrides,
      stockParts: {
        sellable: batches.reduce((all, { qty, expired }) => all + (expired ? 0 : qty), 0),
        expired: 0,
        nearExpiry: 0,
      },
      batches: batches.map(({ qty, mrp, expired = false }, index) => ({
        id: `mbt_sale${index}00000000000000`,
        batchNo: `B${index}`,
        expiry: '12/29',
        qty,
        mrp,
        purchaseRate: 60,
        supplierId: null,
        expired,
      })),
    }),
  );
}

const mapOf = (item: InvoiceCatalogItem) => new Map([[item.key, item]]);
const billOf = (
  rows: InvoiceLineForm[],
  item: InvoiceCatalogItem,
  overallPct = 0,
): number => saleTotals(rows, overallPct, mapOf(item)).bill;

describe('a sale over packs with different MRPs (bug 66)', () => {
  // Two old packs at ₹100, then new ones at ₹120
  const cream = medicine([
    { qty: 2, mrp: 100 },
    { qty: 10, mrp: 120 },
  ]);
  const row = (qty: number, discountPct = 0) => ({
    ...lineFromCatalog(cream, { qty }),
    discountPct,
  });

  it('bills each pack at the MRP printed on it', () => {
    expect([1, 2, 3, 5].map((qty) => billOf([row(qty)], cream))).toEqual([
      10_000, 20_000, 32_000, 56_000,
    ]);
    const packs = rowPacks([row(3)], 0, mapOf(cream));
    expect(packs).toEqual([
      { qty: 2, rate: 10_000 },
      { qty: 1, rate: 12_000 },
    ]);
    expect(packsFinal(packs, 10)).toBe(28_800);
  });

  it('gives a second row of the medicine the packs the first one left', () => {
    const rows = [row(2), blankLine(), row(1)];
    expect(rowPacks(rows, 2, mapOf(cream))).toEqual([{ qty: 1, rate: 12_000 }]);
    expect(billOf(rows, cream)).toBe(32_000);
    expect(saleItemsOf(rows, mapOf(cream))).toEqual([
      { medicineId: cream.key, qty: 3, discountPct: 0, description: null },
    ]);
  });

  it('keeps the bill of rows with different discounts: each weighs what its packs cost', () => {
    // 2 × ₹100 less 10% and 1 × ₹120: ₹300, not the ₹298.67 of a discount weighed by packs
    const rows = [row(2, 10), row(1)];
    expect(saleItemsOf(rows, mapOf(cream))[0]?.discountPct).toBe(6.25);
    expect(billOf(rows, cream)).toBe(30_000);
  });

  it('turns a typed Final into the discount of the packs drawn', () => {
    const packs = rowPacks([row(3)], 0, mapOf(cream));
    expect(discountForPacksFinal(packs, 28_800)).toBe(10);
    expect(discountForPacksFinal(packs, 99_999)).toBe(0);
    expect(discountForPacksFinal(packs, -1)).toBe(100);
    expect(discountForPacksFinal([], 100)).toBe(0);
  });

  it('takes the overall percent off the right bill', () => {
    expect(saleTotals([row(3)], 10, mapOf(cream))).toEqual({
      subtotal: 32_000,
      lineDiscount: 0,
      gst: 0,
      lineNet: 32_000,
      overallDiscount: 3_200,
      bill: 28_800,
    });
  });
});

describe('the packs a sale draws', () => {
  it('skips expired packs, and takes the medicine’s MRP for a batch without one', () => {
    const item = medicine([
      { qty: 5, mrp: 80, expired: true },
      { qty: 1, mrp: null },
      { qty: 4, mrp: 130 },
    ]);
    expect(item.price).toBe(10_000);
    expect(billOf([lineFromCatalog(item, { qty: 2 })], item)).toBe(23_000);
  });

  it('sells loose units at each pack’s MRP over its units, rounded down', () => {
    // ₹125.55 and ₹130.09 a strip of ten: ₹12.55 and ₹13 a tablet
    const strip = medicine(
      [
        { qty: 10, mrp: 125.55 },
        { qty: 10, mrp: 130.09 },
      ],
      { unitsPerPack: 10 },
    );
    expect(billOf([lineFromCatalog(strip, { qty: 15 })], strip)).toBe(19_050);
  });

  it('rounds each batch’s discount to the paisa, as the server’s lines are', () => {
    const item = medicine([
      { qty: 1, mrp: 9.99 },
      { qty: 1, mrp: 9.99 },
      { qty: 1, mrp: 9.99 },
    ]);
    // 5% of ₹9.99 is 49.95 paise, 50 on each of the three lines
    const totals = saleTotals(
      [{ ...lineFromCatalog(item, { qty: 3 }), discountPct: 5 }],
      0,
      mapOf(item),
    );
    expect([totals.lineDiscount, totals.bill]).toEqual([150, 2_847]);
  });

  it('names batches at one price together, and units beyond the stock at the last price', () => {
    const item = medicine([
      { qty: 1, mrp: 100 },
      { qty: 2, mrp: 120 },
      { qty: 1, mrp: 100 },
      { qty: 1, mrp: 90 },
    ]);
    const packs = rowPacks([lineFromCatalog(item, { qty: 7 })], 0, mapOf(item));
    expect(packsByRate(packs)).toEqual([
      { qty: 2, rate: 10_000 },
      { qty: 2, rate: 12_000 },
      { qty: 3, rate: 9_000 },
    ]);
  });

  it('keeps the price a row was filled with when the list lacks its medicine', () => {
    const gone = {
      ...blankLine(),
      medicineId: 'med_gone',
      name: 'Gone',
      qty: 2,
      rate: 5_000,
    };
    expect(saleTotals([gone], 0, new Map()).bill).toBe(10_000);
    expect(rowPacks([gone], 4, new Map())).toEqual([]);
  });

  it('is free for a medicine just added as typed: it has no MRP yet', () => {
    const quick = medicine([], { mrp: 0 });
    expect(billOf([lineFromCatalog(quick)], quick)).toBe(0);
  });
});
