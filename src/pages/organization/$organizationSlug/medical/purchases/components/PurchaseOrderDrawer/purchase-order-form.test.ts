import { describe, expect, it } from 'vitest';

import { GST_PERCENT_VALUES } from '@/shared/api/app/offerings-contracts.ts';
import {
  medicineRow,
  purchaseOrderRow,
  TEST_MEDICINE_ID,
  TEST_SUPPLIER_ID,
} from '@/tests/utils/medical-doubles.ts';

import {
  emptyOrderLine,
  lineAtGst,
  lineMoney,
  linesMissingRate,
  linesOverPacks,
  newOrderForm,
  ORDER_LINES_MAX,
  orderFormOf,
  orderInputOf,
  orderLineFor,
  orderLinesProblem,
  orderMoney,
  orderServerFields,
  percentOnTop,
  pickedLines,
  rateOfCost,
  reorderLines,
  reorderSupplier,
  suggestedRateOf,
  supplierCostOf,
  switchedLines,
  typedMedicineKey,
  typedMedicineName,
  withReorderLines,
} from './purchase-order-form.ts';

const KR_ID = 'sup_krmedical000000000000';

/** Uncap: Ankur Pharma ₹452 · K R Medical Agency ₹440 (its best). */
const UNCAP = medicineRow({
  id: 'med_uncap0000000000000000',
  name: 'Uncap',
  supplierRates: [
    {
      supplierId: TEST_SUPPLIER_ID,
      supplierName: 'Ankur Pharma',
      rate: 452,
      free: 0,
      leadDays: 2,
    },
    {
      supplierId: KR_ID,
      supplierName: 'K R Medical Agency',
      rate: 440,
      free: 0,
      leadDays: 1,
    },
  ],
  bestRate: { supplierId: KR_ID, supplierName: 'K R Medical Agency', rate: 440 },
});

/** Arganlif: 2 of 10, Low (the server's), sold by K R Medical Agency at ₹677. */
const ARGANLIF = medicineRow({
  id: 'med_arganlif0000000000000',
  name: 'Arganlif Hair Serum 50 ml',
  stock: 2,
  maxStock: 10,
  stockLevel: 'low',
  supplierRates: [
    {
      supplierId: KR_ID,
      supplierName: 'K R Medical Agency',
      rate: 677,
      free: 0,
      leadDays: 1,
    },
  ],
  bestRate: { supplierId: KR_ID, supplierName: 'K R Medical Agency', rate: 677 },
});

/** Trichospire: Out of 10, sold by K R Medical Agency and Ankur Pharma. */
const TRICHOSPIRE = medicineRow({
  id: 'med_trichospire0000000000',
  name: 'Trichospire',
  stock: 0,
  maxStock: 10,
  stockLevel: 'out',
  supplierRates: [
    {
      supplierId: TEST_SUPPLIER_ID,
      supplierName: 'Ankur Pharma',
      rate: 300,
      free: 0,
      leadDays: 2,
    },
    {
      supplierId: KR_ID,
      supplierName: 'K R Medical Agency',
      rate: 310,
      free: 0,
      leadDays: 1,
    },
  ],
});

describe('the purchase order’s form (medical.md:254–267)', () => {
  it('totals qty × rate in paise — free units cost nothing — over the picked lines', () => {
    const lines = [
      {
        medicineId: 'a',
        qty: 4,
        free: 2,
        rate: 52_900,
        mrp: 0,
        gst: '0',
        suggested: null,
      },
      { ...emptyOrderLine(), rate: 10_000 },
    ];
    expect(lineMoney(lines[0] ?? emptyOrderLine(), true).amount).toBe(211_600);
    expect(orderMoney(lines, true).amount).toBe(211_600);
    expect(pickedLines(lines)).toHaveLength(1);
    expect(
      linesMissingRate([...lines, { ...emptyOrderLine(), medicineId: 'b' }]),
    ).toEqual([2]);
  });

  // clinozy-be feat-purchase-line-gst A-1, A-2: the invoice calculation, per line to the paisa.
  it('splits a line into taxable and GST — inside an inclusive rate, on top of an exclusive one', () => {
    const line = {
      ...emptyOrderLine(),
      medicineId: 'a',
      qty: 10,
      rate: 11_200,
      gst: '12',
    };
    expect(lineMoney(line, true)).toEqual({
      taxable: 100_000,
      gst: 12_000,
      amount: 112_000,
    });
    expect(lineMoney(line, false)).toEqual({
      taxable: 112_000,
      gst: 13_440,
      amount: 125_440,
    });
    const zero = { ...line, gst: '0' };
    expect(orderMoney([line, zero], true)).toEqual({
      taxable: 212_000,
      gst: 12_000,
      amount: 224_000,
    });
  });

  // The Items step's head and the save's check read this one rule (QA-04's pattern).
  it('says why lines cannot be sent: none picked, more than 50, a rate missing', () => {
    expect(orderLinesProblem([])).toBe('empty');
    expect(orderLinesProblem([emptyOrderLine()])).toBe('empty');
    const many = Array.from({ length: ORDER_LINES_MAX + 1 }, (_line, index) => ({
      ...emptyOrderLine(),
      medicineId: `med-${index}`,
      rate: 100,
    }));
    expect(orderLinesProblem(many)).toBe('tooMany');
    expect(orderLinesProblem(many.slice(0, ORDER_LINES_MAX))).toBeNull();
    expect(orderLinesProblem([{ ...emptyOrderLine(), medicineId: 'a' }])).toBe('rate');
  });

  it('takes at most 9999 packs of a medicine, free ones and all its lines included (bug 58)', () => {
    const packs = (medicineId: string, qty: number, free = 0) => ({
      ...emptyOrderLine(),
      medicineId,
      qty,
      free,
      rate: 100,
    });
    expect(orderLinesProblem([packs('a', 9999)])).toBeNull();
    expect(orderLinesProblem([packs('a', 9999, 1)])).toBe('packs');
    expect(
      linesOverPacks([packs('a', 5000), packs('b', 9999), packs('a', 4999)]),
    ).toEqual([]);
    expect(
      linesOverPacks([packs('a', 5000), packs('b', 9999), packs('a', 5000)]),
    ).toEqual([0, 2]);
    const typed = (name: string) => packs(typedMedicineKey(name), 5000);
    expect(linesOverPacks([typed('Zincovit'), typed('zincovit ')])).toEqual([0, 1]);
  });

  it('prices a medicine at the order’s supplier, else its best rate, else nothing — the API’s rupees as paise', () => {
    expect(supplierCostOf(UNCAP, TEST_SUPPLIER_ID)).toBe(45_200);
    expect(supplierCostOf(UNCAP, 'sup_other0000000000000000')).toBe(44_000);
    expect(supplierCostOf(undefined, null)).toBe(0);
  });

  it('"Reorder low stock": every medicine the server reads low or out, filled up, at the supplier most of them use', () => {
    const medicines = [UNCAP, ARGANLIF, TRICHOSPIRE];
    const supplierId = reorderSupplier(medicines);
    expect(supplierId).toBe(KR_ID);
    const lines = reorderLines(medicines, supplierId, true);
    expect(lines.map((line) => [line.medicineId, line.qty, line.rate])).toEqual([
      [ARGANLIF.id, 8, 67_700],
      [TRICHOSPIRE.id, 10, 31_000],
    ]);
    // With GST on top, the same costs less their 12 %.
    expect(reorderLines(medicines, supplierId, false).map((line) => line.rate)).toEqual([
      60_446, 27_679,
    ]);
    expect(reorderSupplier([])).toBeNull();
  });

  it('opens a saved order with its rates as paise, and sends a form as the contract’s fields in rupees', () => {
    const order = purchaseOrderRow({ stage: 'ordered', apiStage: 'ordered' });
    const form = orderFormOf(order);
    expect(form).toMatchObject({ supplierId: TEST_SUPPLIER_ID, billNo: 'T-82370' });
    expect(
      form.lines.map((line) => [
        line.medicineId,
        line.qty,
        line.free,
        line.rate,
        line.gst,
      ]),
    ).toEqual([[TEST_MEDICINE_ID, 10, 1, 42_360, '12']]);
    expect(form.gstInclusive).toBe(true);
    expect(orderInputOf(form)).toEqual({
      supplierId: TEST_SUPPLIER_ID,
      supplierBillNo: 'T-82370',
      date: '2026-10-04',
      note: null,
      items: [
        {
          medicineId: TEST_MEDICINE_ID,
          qty: 10,
          free: 1,
          rate: 423.6,
          mrp: null,
          gstPercent: 12,
          gstInclusive: true,
        },
      ],
    });
    expect(orderInputOf({ ...form, gstInclusive: false }).items[0]?.gstInclusive).toBe(
      false,
    );
    const fresh = newOrderForm(TEST_SUPPLIER_ID, [emptyOrderLine()]);
    expect(orderInputOf({ ...fresh, billNo: '  ' })).toMatchObject({
      supplierId: TEST_SUPPLIER_ID,
      supplierBillNo: null,
      items: [],
    });
    expect(orderInputOf({ ...form, supplierId: null }).supplierId).toBe('');
  });

  it('sends a medicine typed on a line by its name, for the server to add (MD26)', () => {
    const key = typedMedicineKey(' Azel cream ');
    expect(typedMedicineName(key)).toBe('Azel cream');
    expect(typedMedicineName(TEST_MEDICINE_ID)).toBeNull();
    expect(typedMedicineName(null)).toBeNull();
    const form = newOrderForm(TEST_SUPPLIER_ID, [
      { ...emptyOrderLine(), medicineId: key, qty: 20, free: 2, rate: 18_000, gst: '12' },
    ]);
    expect(orderInputOf(form).items).toEqual([
      {
        medicineId: null,
        newMedicineName: 'Azel cream',
        qty: 20,
        free: 2,
        rate: 180,
        mrp: null,
        gstPercent: 12,
        gstInclusive: true,
      },
    ]);
  });

  it('maps a refused save’s fields onto the rows it sent — a blank row is not sent', () => {
    const fields = orderServerFields([
      { ...emptyOrderLine(), medicineId: TEST_MEDICINE_ID, rate: 100, gst: '12' },
      emptyOrderLine(),
      { ...emptyOrderLine(), medicineId: typedMedicineKey('Azel cream') },
    ]);
    expect(fields).toMatchObject({
      supplierBillNumber: 'billNo',
      orderDate: 'date',
      items: 'lines',
      'items.0.rate': 'lines.0.rate',
      'items.1.rate': 'lines.2.rate',
      'items.1.newMedicineName': 'lines.2.medicineId',
    });
  });

  // Bug 117: one tap on "Reorder low stock" replaced every row typed on the order.
  describe('"Reorder low stock" on an order already begun (bug 117)', () => {
    const SUNSTOP = medicineRow({ id: 'med_sunstop0000000000000', name: 'Sunstop Gel' });
    const LIP_BALM = medicineRow({ id: 'med_lipbalm0000000000000', name: 'Lip Balm' });
    const typedRows = () => [
      {
        ...emptyOrderLine(),
        medicineId: SUNSTOP.id,
        qty: 30,
        free: 3,
        rate: 24_500,
        gst: '12',
      },
      {
        ...emptyOrderLine(),
        medicineId: typedMedicineKey('new foot cream'),
        qty: 12,
        rate: 9_000,
      },
      { ...emptyOrderLine(), medicineId: LIP_BALM.id, qty: 24, rate: 4_000, gst: '12' },
    ];
    const medicines = [SUNSTOP, LIP_BALM, UNCAP, ARGANLIF, TRICHOSPIRE];

    it('keeps the typed rows with their packs, free packs and rates; the low medicines come below', () => {
      const lines = typedRows();
      const result = withReorderLines(lines, medicines, KR_ID, true);
      expect(result.allFit).toBe(true);
      expect(result.lines.slice(0, 3)).toEqual(lines);
      expect(result.lines.slice(3).map((line) => line.medicineId)).toEqual([
        ARGANLIF.id,
        TRICHOSPIRE.id,
      ]);
    });

    it('adds a low medicine already on the order once, and a second tap adds nothing', () => {
      const typedLow = {
        ...emptyOrderLine(),
        medicineId: ARGANLIF.id,
        qty: 2,
        rate: 50_000,
      };
      const first = withReorderLines([typedLow], medicines, KR_ID, true);
      expect(first.lines).toEqual([
        typedLow,
        reorderLines([TRICHOSPIRE], KR_ID, true)[0],
      ]);
      const second = withReorderLines(first.lines, medicines, KR_ID, true);
      expect(second).toEqual({ lines: first.lines, allFit: true });
    });

    it('never adds a low medicine already typed by its name, whatever its case', () => {
      const typedByName = {
        ...emptyOrderLine(),
        medicineId: typedMedicineKey(' arganlif hair SERUM 50 ml '),
        qty: 3,
        rate: 48_000,
      };
      const result = withReorderLines([typedByName], medicines, KR_ID, true);
      expect(result.lines.map((line) => line.medicineId)).toEqual([
        typedByName.medicineId,
        TRICHOSPIRE.id,
      ]);
    });

    it('drops an untouched blank row, keeps a blank row with a figure typed in it', () => {
      const blank = emptyOrderLine();
      const begun = { ...emptyOrderLine(), qty: 4 };
      const result = withReorderLines([blank, begun], medicines, KR_ID, true);
      expect(result.lines).toEqual([begun, ...reorderLines(medicines, KR_ID, true)]);
    });

    it('fills an empty order as before', () => {
      expect(withReorderLines([], medicines, KR_ID, false)).toEqual({
        lines: reorderLines(medicines, KR_ID, false),
        allFit: true,
      });
    });

    it('on a full order loses nothing and says not every low medicine fitted', () => {
      const full = Array.from({ length: ORDER_LINES_MAX }, (_, index) => ({
        ...emptyOrderLine(),
        medicineId: typedMedicineKey(`item ${String(index)}`),
        rate: 100,
      }));
      const result = withReorderLines(full, medicines, KR_ID, true);
      expect(result).toEqual({ lines: full, allFit: false });
    });
  });
});

/** A medicine at 18 % GST: Ankur Pharma's pack costs ₹118 with it, K R Medical Agency's ₹110. */
const AZELAN = medicineRow({
  id: 'med_azelan000000000000000',
  name: 'Azelan 20% Cream',
  gstPct: 18,
  supplierRates: [
    {
      supplierId: TEST_SUPPLIER_ID,
      supplierName: 'Ankur Pharma',
      rate: 118,
      free: 0,
      leadDays: 2,
    },
    {
      supplierId: KR_ID,
      supplierName: 'K R Medical Agency',
      rate: 110,
      free: 0,
      leadDays: 1,
    },
  ],
  bestRate: { supplierId: KR_ID, supplierName: 'K R Medical Agency', rate: 110 },
});

// fix-medicine-stock-returns MS7: the server keeps every buying rate with its GST.
describe('a filled-in rate and the order’s GST switch', () => {
  const filled = (gstInclusive: boolean) =>
    orderLineFor(AZELAN, TEST_SUPPLIER_ID, gstInclusive, { qty: 10 });

  it('gives back the rate typed with GST on top, whatever its paise and GST rate', () => {
    const wrong: string[] = [];
    for (const gst of GST_PERCENT_VALUES) {
      for (let rate = 1; rate <= 100_000; rate += 1) {
        const cost = Math.round((rate * (100 + gst)) / 100);
        if (rateOfCost(cost, percentOnTop(gst, false)) !== rate)
          wrong.push(`${rate} at ${gst}%`);
        if (rateOfCost(cost, percentOnTop(gst, true)) !== cost)
          wrong.push(`${cost} with ${gst}%`);
      }
    }
    expect(GST_PERCENT_VALUES).toEqual([0, 5, 12, 18, 28]);
    expect(wrong).toEqual([]);
  });

  it('fills in the supplier’s cost with its GST, or without it when GST goes on top', () => {
    expect(suggestedRateOf(AZELAN, TEST_SUPPLIER_ID, true)).toEqual({
      cost: 11_800,
      rate: 11_800,
    });
    expect(suggestedRateOf(AZELAN, TEST_SUPPLIER_ID, false)).toEqual({
      cost: 11_800,
      rate: 10_000,
    });
    for (const inclusive of [true, false]) {
      expect(orderMoney([filled(inclusive)], inclusive)).toEqual({
        taxable: 100_000,
        gst: 18_000,
        amount: 118_000,
      });
    }
  });

  it('starts at the best cost — ₹110 against ₹118 — when the supplier has no price', () => {
    expect(supplierCostOf(AZELAN, null)).toBe(11_000);
    expect(orderLineFor(AZELAN, 'sup_other0000000000000000', true).rate).toBe(11_000);
  });

  it('keeps a filled-in rate’s cost when the switch moves, and its rate when it moves back', () => {
    const start = [filled(true)];
    const onTop = switchedLines(start, false);
    expect(onTop[0]?.rate).toBe(10_000);
    expect(orderMoney(onTop, false).amount).toBe(118_000);
    expect(switchedLines(onTop, true)).toEqual(start);
    let lines = start;
    for (let round = 0; round < 5; round += 1) {
      lines = switchedLines(switchedLines(lines, false), true);
    }
    expect(lines).toEqual(start);
  });

  it('leaves a typed or saved rate as it is', () => {
    const typed = orderLineFor(AZELAN, TEST_SUPPLIER_ID, true, { rate: 10_000 });
    expect(typed.suggested).toBeNull();
    expect(switchedLines([typed], false)).toEqual([typed]);
    // Typed over a filled-in one: no longer filled in, even once it reads ₹118 again.
    const [over] = switchedLines([{ ...filled(true), rate: 9_000 }], false);
    expect(over).toMatchObject({ rate: 9_000, suggested: null });
    const again = { ...(over ?? emptyOrderLine()), rate: 11_800 };
    expect(switchedLines(switchedLines([again], true), false)).toEqual([again]);
    const saved = orderFormOf(purchaseOrderRow()).lines;
    expect(saved.every((line) => line.suggested === null)).toBe(true);
    expect(switchedLines(saved, false)).toEqual(saved);
  });

  it('takes the line’s own GST percent once it was changed', () => {
    const changed = { ...filled(true), gst: '28' };
    const onTop = switchedLines([changed], false);
    // ₹118 ÷ 1.28
    expect(onTop[0]?.rate).toBe(9_219);
    expect(switchedLines(onTop, true)).toEqual([changed]);
  });

  it('keeps the cost when the percent changes, in either order with the switch, and comes back', () => {
    const start = filled(true);
    for (const percent of GST_PERCENT_VALUES) {
      const gst = String(percent);
      const percentFirst = switchedLines([lineAtGst(start, gst, true)], false);
      const switchFirst = switchedLines([start], false).map((line) =>
        lineAtGst(line, gst, false),
      );
      expect(switchFirst).toEqual(percentFirst);
      // Whole-paise rates: within a paisa a pack of ₹1,180.
      const { amount } = orderMoney(switchFirst, false);
      expect(Math.abs(amount - 118_000)).toBeLessThanOrEqual(10);
      const back = switchFirst.map((line) => lineAtGst(line, '18', false));
      expect(switchedLines(back, true)).toEqual([start]);
    }
    expect(lineAtGst(filled(false), '5', false).rate).toBe(11_238);
  });

  it('leaves a typed rate as it is when the percent changes', () => {
    const typed = orderLineFor(AZELAN, TEST_SUPPLIER_ID, false, { rate: 10_000 });
    expect(lineAtGst(typed, '5', false)).toEqual({ ...typed, gst: '5' });
    const over = lineAtGst({ ...filled(false), rate: 9_000 }, '5', false);
    expect(over).toMatchObject({ rate: 9_000, gst: '5', suggested: null });
  });

  it('never sends what was filled in, only the line’s rate', () => {
    const form = newOrderForm(TEST_SUPPLIER_ID, [filled(true)]);
    expect(orderInputOf(form).items[0]).not.toHaveProperty('suggested');
  });
});
