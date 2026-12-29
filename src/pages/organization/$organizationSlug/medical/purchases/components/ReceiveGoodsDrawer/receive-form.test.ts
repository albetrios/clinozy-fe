import { describe, expect, it } from 'vitest';

import { purchaseOrderRow } from '@/tests/utils/medical-doubles.ts';

import type { PurchaseOrderRow } from '../../../shared/medical-contracts.ts';
import { typedMedicineKey } from '../PurchaseOrderDrawer/purchase-order-form.ts';
import {
  emptyUnexpectedLine,
  orderGstInclusive,
  overOrderedLines,
  pickedMedicineOf,
  receiveFormOf,
  type ReceiveFormValues,
  receiveInputOf,
  type ReceiveLineValues,
  receiveTotal,
  reloadedForm,
  withMedicineMrps,
} from './receive-form.ts';

const EPRIVA_ID = 'med_epriva000000000000000';
const AZELAN_ID = 'med_azelan000000000000000';
const GLYCOLAC_ID = 'med_glyco0000000000000000';

type OrderLine = PurchaseOrderRow['lines'][number];

/** An order's lines from what a test is about: 10 Epriva Tab at ₹200, 18% on top. */
function orderOf(
  lines: Partial<OrderLine>[],
  patch: Partial<PurchaseOrderRow> = {},
): PurchaseOrderRow {
  const [base] = purchaseOrderRow().lines;
  if (!base) throw new Error('expected a line');
  return purchaseOrderRow({
    stage: 'ordered',
    apiStage: 'ordered',
    ...patch,
    lines: lines.map((line, index) => ({
      ...base,
      id: `mpoi_line${index}`,
      medicineId: EPRIVA_ID,
      medicineName: 'Epriva Tab',
      qty: 10,
      free: 0,
      rate: 200,
      mrp: null,
      amount: 2360,
      gstPercent: 18,
      gstInclusive: false,
      ...line,
    })),
  });
}

const extraOf = (patch: Partial<ReceiveLineValues> = {}): ReceiveLineValues => ({
  ...emptyUnexpectedLine(false),
  medicineId: EPRIVA_ID,
  name: 'Epriva Tab',
  qty: 5,
  rate: 20_000,
  gst: '18',
  ...patch,
});

/** The form with cells typed over, by line. */
const typedOver = (
  form: ReceiveFormValues,
  cells: Partial<ReceiveLineValues>[],
  note = form.note,
): ReceiveFormValues => ({
  ...form,
  note,
  lines: form.lines.map((line, index) => ({ ...line, ...cells[index] })),
});

describe('the order’s GST on an unexpected line (MS8)', () => {
  it('reads the order’s switch as its own drawer does: inclusive unless every line is exclusive', () => {
    expect(orderGstInclusive(orderOf([{}, {}]))).toBe(false);
    expect(orderGstInclusive(orderOf([{}, { gstInclusive: true }]))).toBe(true);
  });

  it('bills GST on top of an extra as on the order: ₹2,360 + 5 × ₹200 + 18% = ₹3,540', () => {
    const { lines } = receiveFormOf(orderOf([{}]));
    expect(receiveTotal([...lines, extraOf()])).toBe(354_000);
    // Inside the rate nothing is added.
    expect(receiveTotal([extraOf({ gstInclusive: true })])).toBe(100_000);
  });

  it('sends the extra’s GST rate and the order’s switch', () => {
    const form = receiveFormOf(orderOf([{}]));
    const { extras } = receiveInputOf(
      { ...form, lines: [...form.lines, extraOf()] },
      '2026-10-09T08:00:00.000Z',
    );
    expect(extras).toEqual([
      expect.objectContaining({ gstPercent: 18, gstInclusive: false, rate: 200 }),
    ]);
  });

  it('takes the ordered line’s rate for a medicine on the order, else its own — a typed one’s default', () => {
    const form = receiveFormOf(orderOf([{}]));
    const picked = {
      id: EPRIVA_ID,
      name: 'Epriva Tab',
      rate: 21_071,
      suggested: { cost: 23_600, rate: 21_071 },
      gstPercent: 12,
      mrp: 30_000,
    };
    // ₹236 a pack: ₹200 with the order's 18% on top.
    expect(pickedMedicineOf(picked, form)).toEqual({
      medicineId: EPRIVA_ID,
      name: 'Epriva Tab',
      rate: 20_000,
      mrp: 30_000,
      gst: '18',
      gstInclusive: false,
      suggested: { cost: 23_600, rate: 20_000 },
    });
    expect(pickedMedicineOf({ ...picked, id: AZELAN_ID }, form)).toMatchObject({
      gst: '12',
      rate: 21_071,
    });
    // Another unexpected line of the medicine is not the order.
    expect(
      pickedMedicineOf(
        { ...picked, id: AZELAN_ID },
        { ...form, lines: [extraOf({ medicineId: AZELAN_ID })] },
      ).gst,
    ).toBe('12');
    const key = typedMedicineKey('Azel cream');
    expect(
      pickedMedicineOf({ ...picked, id: key, rate: 0, suggested: null }, form),
    ).toMatchObject({ medicineId: key, gst: '12', rate: 0, suggested: null });
  });
});

describe('each line’s own GST', () => {
  const mixed = [
    { gstPercent: 18 as const, gstInclusive: false },
    { medicineId: GLYCOLAC_ID, gstPercent: 5 as const, gstInclusive: true },
  ];
  const medicine = {
    id: EPRIVA_ID,
    name: 'Epriva Tab',
    rate: 23_600,
    suggested: { cost: 23_600, rate: 23_600 },
    gstPercent: 12,
    mrp: 0,
  };

  it('an extra of a mixed order takes its ordered line’s: ₹200 + 18%, sent and billed on top', () => {
    const form = receiveFormOf(orderOf(mixed));
    expect(form.gstInclusive).toBe(true);
    const picked = pickedMedicineOf(medicine, form);
    expect(picked).toMatchObject({ gst: '18', gstInclusive: false, rate: 20_000 });
    const extra = extraOf({ ...picked, qty: 5 });
    expect(receiveTotal([extra])).toBe(118_000);
    expect(
      receiveInputOf({ ...form, lines: [...form.lines, extra] }, 'read').extras,
    ).toEqual([expect.objectContaining({ gstPercent: 18, gstInclusive: false })]);
    // A medicine not on the order takes the order's choice.
    expect(pickedMedicineOf({ ...medicine, id: AZELAN_ID }, form)).toMatchObject({
      gst: '12',
      gstInclusive: true,
      rate: 23_600,
    });
  });

  it('a medicine on several lines: the first one’s GST', () => {
    const form = receiveFormOf(
      orderOf([{ gstPercent: 5, gstInclusive: true }, { gstPercent: 18 }]),
    );
    expect(pickedMedicineOf(medicine, form)).toMatchObject({
      gst: '5',
      gstInclusive: true,
    });
  });

  it('bills a short line as the server: 2 of 4 at ₹33.33 + 5% is ₹69.99', () => {
    const { lines } = receiveFormOf(
      orderOf([{ qty: 4, rate: 33.33, gstPercent: 5, amount: 139.99 }]),
    );
    expect(receiveTotal(lines)).toBe(13_999);
    expect(receiveTotal(lines.map((line) => ({ ...line, received: 2 })))).toBe(6_999);
  });
});

describe('reloadedForm — the order read again under what was typed (MS9)', () => {
  const twoLines = [
    { medicineId: EPRIVA_ID, qty: 10, free: 2 },
    { medicineId: GLYCOLAC_ID, medicineName: 'Glycolac Cream', qty: 4 },
  ];

  it('keeps each medicine’s batch and expiry wherever its line is now, drops a removed one’s, leaves a new one blank', () => {
    const filled = receiveFormOf(orderOf(twoLines));
    const current = typedOver(filled, [
      { batchNo: 'EP77', expiry: '12/27' },
      { batchNo: 'GL88', expiry: '01/28' },
    ]);
    const fresh = receiveFormOf(
      orderOf([
        { id: 'mpoi_new', medicineId: AZELAN_ID, medicineName: 'Azelan' },
        { id: 'mpoi_moved', medicineId: EPRIVA_ID, qty: 12, rate: 210, gstPercent: 12 },
      ]),
    );
    const { lines } = reloadedForm(current, filled, fresh);
    expect(lines).toEqual([
      fresh.lines[0],
      { ...fresh.lines[1], batchNo: 'EP77', expiry: '12/27' },
    ]);
    // The new line's own id, count, rate and GST.
    expect(lines[1]).toMatchObject({
      lineId: 'mpoi_moved',
      received: 12,
      rate: 21_000,
      gst: '12',
    });
  });

  it('takes the new counts, MRP and tick where the user left them', () => {
    const filled = receiveFormOf(orderOf([{ qty: 10, free: 2, mrp: 300 }]));
    const fresh = receiveFormOf(orderOf([{ qty: 8, free: 1, mrp: 320 }]));
    expect(reloadedForm(filled, filled, fresh).lines[0]).toMatchObject({
      received: 8,
      receivedFree: 1,
      mrp: 32_000,
      arrived: true,
    });
  });

  it('keeps the counts, MRP and tick the user changed, a count above the new order for the save to ask about', () => {
    const filled = receiveFormOf(orderOf([{ qty: 10, free: 4, mrp: 300 }]));
    const current = typedOver(filled, [
      { received: 7, receivedFree: 3, mrp: 31_000, arrived: false },
    ]);
    const against = (qty: number, free: number) =>
      reloadedForm(current, filled, receiveFormOf(orderOf([{ qty, free, mrp: 320 }])))
        .lines[0];
    expect(against(12, 5)).toMatchObject({
      received: 7,
      receivedFree: 3,
      mrp: 31_000,
      arrived: false,
    });
    const less = against(5, 0);
    expect(less).toMatchObject({ received: 7, receivedFree: 3 });
    expect(overOrderedLines(less ? [{ ...less, arrived: true }] : [])).toEqual([0]);
  });

  it('does not take the MRP a medicine filled in for one the user typed', () => {
    const mrpOf = () => 650;
    const filled = withMedicineMrps(receiveFormOf(orderOf([{}])), mrpOf);
    expect(filled.lines[0]?.mrp).toBe(65_000);
    const fresh = withMedicineMrps(receiveFormOf(orderOf([{ mrp: 700 }])), mrpOf);
    expect(reloadedForm(filled, filled, fresh).lines[0]?.mrp).toBe(70_000);
    const cleared = typedOver(filled, [{ mrp: 0 }]);
    expect(reloadedForm(cleared, filled, fresh).lines[0]?.mrp).toBe(0);
  });

  describe('a medicine on the order twice', () => {
    const batches = [
      { batchNo: 'ONE', expiry: '01/28' },
      { batchNo: 'TWO', expiry: '02/28' },
    ];
    const batchesAfter = (before: Partial<OrderLine>[], next: Partial<OrderLine>[]) => {
      const filled = receiveFormOf(orderOf(before));
      return reloadedForm(
        typedOver(filled, batches),
        filled,
        receiveFormOf(orderOf(next)),
      ).lines.map((line) => line.batchNo);
    };

    it('carries only between lines that match in full', () => {
      expect(batchesAfter([{ qty: 10 }, { qty: 5 }], [{ qty: 5 }, { qty: 10 }])).toEqual([
        'TWO',
        'ONE',
      ]);
      // The second changed: it may be another line now.
      expect(batchesAfter([{ qty: 10 }, { qty: 5 }], [{ qty: 10 }, { qty: 6 }])).toEqual([
        'ONE',
        '',
      ]);
    });

    it.each([
      ['free', { free: 1 }],
      ['rate', { rate: 201 }],
      ['MRP', { mrp: 301 }],
      ['GST', { gstPercent: 12 as const }],
    ])('leaves a line whose %s differs blank', (_name, change) => {
      expect(batchesAfter([{}, { qty: 5 }], [{ ...change }, { qty: 5 }])).toEqual([
        '',
        'TWO',
      ]);
    });

    it('leaves blank what cannot be told apart: two alike and then one, or one split in two', () => {
      expect(batchesAfter([{}, {}], [{}])).toEqual(['']);
      expect(batchesAfter([{}], [{}, {}])).toEqual(['', '']);
      expect(batchesAfter([{ qty: 10 }], [{ qty: 6 }, { qty: 4 }])).toEqual(['', '']);
    });

    it('keeps two alike lines as they were while both are still there', () => {
      expect(batchesAfter([{}, {}], [{}, {}])).toEqual(['ONE', 'TWO']);
    });
  });

  it('keeps the unexpected lines after the new order’s own', () => {
    const filled = receiveFormOf(orderOf(twoLines));
    const extra = extraOf({ batchNo: 'X1', expiry: '03/28' });
    const current = { ...filled, lines: [...filled.lines, extra] };
    const fresh = receiveFormOf(orderOf([{ medicineId: AZELAN_ID }]));
    expect(reloadedForm(current, filled, fresh).lines).toEqual([...fresh.lines, extra]);
  });

  it('a moved GST switch re-fits a filled-in extra rate, and leaves a typed one', () => {
    const filled = receiveFormOf(orderOf([{}]));
    const fresh = receiveFormOf(orderOf([{ gstInclusive: true }]));
    const suggested = { cost: 23_600, rate: 20_000 };
    const current = {
      ...filled,
      lines: [
        ...filled.lines,
        extraOf({ suggested }),
        extraOf({ suggested, rate: 19_000 }),
      ],
    };
    const { lines, gstInclusive } = reloadedForm(current, filled, fresh);
    expect(gstInclusive).toBe(true);
    expect(lines.slice(1).map((line) => line.rate)).toEqual([23_600, 19_000]);
  });

  it('an extra whose medicine was ordered meanwhile takes that line’s GST, as a new pick does', () => {
    const filled = receiveFormOf(orderOf([{}]));
    const extra = extraOf({
      medicineId: GLYCOLAC_ID,
      suggested: { cost: 23_600, rate: 20_000 },
    });
    const current = { ...filled, lines: [...filled.lines, extra] };
    const fresh = receiveFormOf(
      orderOf([{}, { medicineId: GLYCOLAC_ID, gstPercent: 5, gstInclusive: true }]),
    );
    expect(reloadedForm(current, filled, fresh).lines.at(-1)).toMatchObject({
      gst: '5',
      gstInclusive: true,
      rate: 23_600,
    });
  });

  it('an extra takes the new percent of its own ordered line, unless another was picked', () => {
    const order = (gstPercent: 5 | 18) =>
      receiveFormOf(orderOf([{ medicineId: GLYCOLAC_ID, gstPercent }]));
    const filled = order(18);
    const extra = (gst: '12' | '18') => extraOf({ medicineId: GLYCOLAC_ID, gst });
    const current = { ...filled, lines: [...filled.lines, extra('18'), extra('12')] };
    const { lines } = reloadedForm(current, filled, order(5));
    expect(lines.slice(1).map((line) => line.gst)).toEqual(['5', '12']);
  });

  it('an extra whose own ordered line moved its GST follows that line, not the order', () => {
    const order = (gstInclusive: boolean) =>
      receiveFormOf(
        orderOf([{ gstInclusive }, { medicineId: GLYCOLAC_ID, gstInclusive: true }]),
      );
    const filled = order(true);
    const extra = extraOf({
      gstInclusive: true,
      rate: 23_600,
      suggested: { cost: 23_600, rate: 23_600 },
    });
    const current = { ...filled, lines: [...filled.lines, extra] };
    expect(reloadedForm(current, filled, order(false)).lines.at(-1)).toMatchObject({
      gstInclusive: false,
      rate: 20_000,
    });
  });

  it('keeps the note once changed, else takes the order’s new one', () => {
    const filled = receiveFormOf(orderOf([{}], { note: 'Old' }));
    const fresh = receiveFormOf(orderOf([{}], { note: 'New' }));
    expect(reloadedForm(filled, filled, fresh).note).toBe('New');
    expect(reloadedForm({ ...filled, note: 'Mine' }, filled, fresh).note).toBe('Mine');
    expect(reloadedForm({ ...filled, note: '' }, filled, fresh).note).toBe('');
  });

  it('a second reload starts from the first one’s order', () => {
    const first = receiveFormOf(orderOf([{ qty: 10 }]));
    const second = receiveFormOf(orderOf([{ qty: 8 }]));
    const third = receiveFormOf(orderOf([{ qty: 9 }]));
    const once = reloadedForm(typedOver(first, [{ batchNo: 'EP77' }]), first, second);
    expect(reloadedForm(once, second, third).lines[0]).toMatchObject({
      received: 9,
      batchNo: 'EP77',
    });
  });
});
