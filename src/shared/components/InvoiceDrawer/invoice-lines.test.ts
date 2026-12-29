import { describe, expect, it } from 'vitest';

import { medicineForm } from '@/shared/api/app/medicines-contracts.ts';
import {
  INVOICE_TEST_OFFERINGS,
  INVOICE_TEST_OFFERS,
  TEST_LHR_ID,
  TEST_PEEL_ID,
} from '@/tests/utils/invoice-doubles.ts';
import { medicineRow } from '@/tests/utils/medical-doubles.ts';

import { blankLine } from './invoice-form.ts';
import {
  coveredSessions,
  lineFromCatalog,
  medicineCatalogItem,
  nearExpiryDiscountChanges,
  offeringCatalogItem,
} from './invoice-lines.ts';
import { rxLines } from './invoice-presets.ts';
import { withAddedLine, withSteppedLine } from './invoice-rows.ts';

const byId = (id: string) => {
  const found = INVOICE_TEST_OFFERINGS.find((row) => row.id === id);
  if (!found) throw new Error(`offering ${id}`);
  return found;
};
const item = (id: string) => offeringCatalogItem(byId(id), null, INVOICE_TEST_OFFERS);

/** Glycolac at ₹162 (the API's rupees): three to sell, two of them near expiry at 20% off, five expired. */
const glycolac = medicineRow({
  id: 'med_glycolac0000000000000',
  name: 'Glycolac Cream',
  composition: 'Glycolic acid 6%',
  mrp: 162,
  stock: 8,
  stockParts: { sellable: 3, expired: 5, nearExpiry: 2 },
  nearExpiryDiscountPct: 20,
});

describe('what an invoice lists (KICKOFF §6.9 Items)', () => {
  it('lists an offering at its "Billed today", naming the live offer — the line itself unpriced', () => {
    // ₹1,800 offer price, ₹149.50 off: ₹1,650.50, in paise for the quick line.
    expect(item(TEST_PEEL_ID)).toMatchObject({
      label: 'Research Peel',
      price: 165_050,
      promo: 'Peel week',
      tone: 'sage',
      line: { offeringId: TEST_PEEL_ID, rate: 0, gstPct: 0, discountPct: 0 },
    });
    expect(item(TEST_LHR_ID)).toMatchObject({ price: 480_000, promo: null, sessions: 7 });
  });

  it('bills a medicine at its MRP in paise, no GST on top (D45), what can be sold apart from what expired', () => {
    const entry = medicineCatalogItem(glycolac);
    expect(entry).toMatchObject({
      kind: 'medicine',
      group: 'topical',
      price: 16_200,
      stock: 3,
      expired: 5,
      nearExpiry: { pct: 20, units: 2 },
      line: { rate: 16_200, gstPct: 0, discountPct: 0 },
    });
    expect(medicineForm('Epriva Tab')).toBe('oral');
    expect(medicineForm('Admosh UV Sunscreen 60g')).toBe('topical');
  });

  it('sells a loose-selling medicine by the unit: the first batch’s MRP over its units, rounded down (D2, D6)', () => {
    const strip = medicineRow({
      ...glycolac,
      mrp: 130,
      unitsPerPack: 10,
      stock: 60,
      batches: [
        { ...glycolac.batches[0]!, id: 'mbt_old', qty: 0, mrp: 140 },
        { ...glycolac.batches[0]!, id: 'mbt_now', qty: 60, mrp: 125.55 },
      ],
    });
    expect(medicineCatalogItem(strip)).toMatchObject({
      price: 1_255,
      unitsPerPack: 10,
      line: { rate: 1_255 },
    });
    // No MRP on the batch: the medicine's, per unit.
    const unrecorded = medicineRow({
      ...strip,
      batches: [{ ...strip.batches[1]!, mrp: null }],
    });
    expect(medicineCatalogItem(unrecorded).price).toBe(1_300);
  });

  it('counts the sessions the server prices as more than one a unit — "Covers 7 sessions" (H:5068)', () => {
    expect(
      coveredSessions([
        { qty: 1, sessionsTotal: 7 },
        { qty: 3, sessionsTotal: 3 },
        { qty: 1, sessionsTotal: null },
      ]),
    ).toBe(7);
  });
});

describe('the quick line’s rows (H:5058 `addI`, `step`)', () => {
  it('adds into the first blank row, else at the end, with the line’s values', () => {
    const peel = item(TEST_PEEL_ID);
    const first = withAddedLine([blankLine()], peel, { qty: 2, discountPct: 10 });
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      id: null,
      offeringId: TEST_PEEL_ID,
      name: 'Research Peel',
      qty: 2,
      discountPct: 10,
      suggestionId: null,
      treatmentIds: [],
    });
    expect(withAddedLine(first, item(TEST_LHR_ID))).toHaveLength(2);
    // A sale's typed "@500" rate.
    expect(lineFromCatalog(medicineCatalogItem(glycolac), { rate: 50_000 }).rate).toBe(
      50_000,
    );
  });

  it('steps a row up and down, dropping it at none and keeping one blank row', () => {
    const peel = item(TEST_PEEL_ID);
    const one = withSteppedLine([blankLine()], peel, 1);
    expect(one[0]?.qty).toBe(1);
    expect(withSteppedLine(one, peel, 1)[0]?.qty).toBe(2);
    const none = withSteppedLine(one, peel, -1);
    expect(none).toEqual([blankLine()]);
    expect(withSteppedLine([blankLine()], peel, -1)).toEqual([blankLine()]);
  });
});

describe('a prescription as lines (`?prescription=`, "⚡ From Rx #500")', () => {
  it('matches its medicines by id, else by name, naming the ones the store lacks', () => {
    const catalog = [medicineCatalogItem(glycolac)];
    const { lines, unmatched } = rxLines(
      {
        id: 'rx-1',
        seq: 500,
        patientId: 'p-1',
        medicines: [
          { medicineId: null, name: 'glycolac cream', qty: 2 },
          { medicineId: null, name: 'Flubolt 400', qty: 8 },
        ],
      },
      catalog,
    );
    expect(lines).toEqual([expect.objectContaining({ name: 'Glycolac Cream', qty: 2 })]);
    expect(unmatched).toEqual(['Flubolt 400']);
  });
});

describe('the near-expiry discount of a sale line', () => {
  const entry = medicineCatalogItem(glycolac);
  const byKey = new Map([[entry.key, entry]]);
  const line = (qty: number) => lineFromCatalog(entry, { qty });

  it('starts on while every unit is near expiry, and off once a fresh one is drawn', () => {
    expect([1, 2, 3].map((qty) => line(qty).discountPct)).toEqual([20, 20, 0]);
  });

  it('is off on fresh stock alone, whatever discount the medicine still has', () => {
    const fresh = medicineCatalogItem(
      medicineRow({
        ...glycolac,
        stockParts: { sellable: 3, expired: 0, nearExpiry: 0 },
      }),
    );
    expect(lineFromCatalog(fresh).discountPct).toBe(0);
  });

  it('follows the quantity of the line it was filled on', () => {
    expect(nearExpiryDiscountChanges([{ ...line(2), qty: 3 }], byKey)).toEqual([
      { index: 0, discountPct: 0 },
    ]);
    expect(nearExpiryDiscountChanges([{ ...line(3), qty: 1 }], byKey)).toEqual([
      { index: 0, discountPct: 20 },
    ]);
    expect(nearExpiryDiscountChanges([line(2), blankLine()], byKey)).toEqual([]);
  });

  it('gives every line of one medicine one answer, from all their units: the server bills them as one', () => {
    expect(nearExpiryDiscountChanges([line(2), line(1)], byKey)).toEqual([
      { index: 0, discountPct: 0 },
      { index: 1, discountPct: 0 },
    ]);
    expect(nearExpiryDiscountChanges([line(1), line(1)], byKey)).toEqual([]);
  });

  it('leaves a typed discount alone — one typed over it, and one from the quick line', () => {
    const typedOver = { ...line(2), qty: 3, discountPct: 5, autoDiscount: false };
    const cleared = { ...line(2), qty: 1, discountPct: 0, autoDiscount: false };
    const quick = { ...lineFromCatalog(entry, { qty: 2, discountPct: 10 }), qty: 3 };
    expect(nearExpiryDiscountChanges([typedOver], byKey)).toEqual([]);
    expect(nearExpiryDiscountChanges([cleared], byKey)).toEqual([]);
    expect(nearExpiryDiscountChanges([quick], byKey)).toEqual([]);
  });
});
