import { describe, expect, it } from 'vitest';

import {
  amountOf,
  contentsOf,
  exceedsStock,
  hasMeasure,
  quantityStep,
  quickQuantities,
  startQuantity,
  stockAfter,
  TREATMENTS,
  treatmentTone,
} from './stock-movement.ts';
import { measuredQuantity, toMilli } from './stock-units.ts';

/** Soframycin: 3 tubes of 30 g. */
const TUBE = { qtyMilli: 3000, sizePerUnit: 30_000, measureUnit: 'g' as const };
/** Gauze: packs of 50 pcs. */
const PACK = { qtyMilli: 14_000, sizePerUnit: 50_000, measureUnit: 'pcs' as const };
/** Water: 1,000 ml bottles. */
const BOTTLE = { qtyMilli: 120_000, sizePerUnit: 1_000_000, measureUnit: 'ml' as const };
/** A kit of 10 ml. */
const KIT = { qtyMilli: 10_000, sizePerUnit: 10_000, measureUnit: 'ml' as const };
/** An item without contents. */
const PIECE = { qtyMilli: 2000, sizePerUnit: null, measureUnit: null };

describe('contents and the measure (`clinic-stock.md:91–93`)', () => {
  it('reads the contents of one unit, and whether the item can be counted in them', () => {
    expect(contentsOf(TUBE)).toBe(30);
    expect(contentsOf(PIECE)).toBeNull();
    expect(hasMeasure(TUBE)).toBe(true);
    expect(hasMeasure(PIECE)).toBe(false);
  });

  it('keeps a typed quantity in what it was typed in', () => {
    expect(amountOf('1', 'unit', TUBE, 'used')).toEqual({ mode: 'unit', milli: 1000 });
    expect(amountOf('0.25', 'unit', TUBE, 'used').milli).toBe(250);
    expect(amountOf('10', 'measure', TUBE, 'used')).toEqual({
      mode: 'measure',
      milli: 10_000,
    });
    expect(amountOf('', 'measure', TUBE, 'used').milli).toBe(0);
    // Without contents the measure is the unit.
    expect(amountOf('2', 'measure', PIECE, 'used')).toEqual({
      mode: 'unit',
      milli: 2000,
    });
  });

  it('reads the balance on screen as all of it — a receipt adds what was typed (bug 60)', () => {
    // 10 g left of a 30 g tube: "0.33 tube · 10 g".
    const rest = { ...TUBE, qtyMilli: 333.333333 };
    expect(amountOf('0.33', 'unit', rest, 'used').milli).toBe(333);
    expect(amountOf('0.333', 'unit', rest, 'damaged').milli).toBe(333);
    expect(amountOf('0.33', 'unit', rest, 'received').milli).toBe(330);
    expect(amountOf('0.32', 'unit', rest, 'used').milli).toBe(320);
  });
});

describe('steps and quick chips (`clinic-stock.md:94–95, 131`)', () => {
  it('steps half a unit, or 10 / 5 / 1 in the measure by the contents', () => {
    expect(quantityStep('unit', TUBE)).toBe(0.5);
    expect(quantityStep('measure', BOTTLE)).toBe(10);
    expect(quantityStep('measure', TUBE)).toBe(5);
    expect(quantityStep('measure', KIT)).toBe(1);
    expect(quantityStep('measure', PIECE)).toBe(0.5);
  });

  it('offers 0.25 · 0.5 · 1 · 2 in units (the drawer adds 5), and 1 · 5 · 10 · 25 · 50 up to the contents', () => {
    expect(quickQuantities('unit', TUBE, 'popover')).toEqual([0.25, 0.5, 1, 2]);
    expect(quickQuantities('unit', TUBE, 'drawer')).toEqual([0.25, 0.5, 1, 2, 5]);
    expect(quickQuantities('measure', TUBE, 'popover')).toEqual([1, 5, 10, 25]);
    expect(quickQuantities('measure', PACK, 'drawer')).toEqual([1, 5, 10, 25, 50]);
    expect(quickQuantities('measure', KIT, 'popover')).toEqual([1, 5, 10]);
  });

  it('starts the measure at the contents up to 10, and units at 1', () => {
    expect(startQuantity('measure', TUBE)).toBe(10);
    expect(startQuantity('measure', { ...TUBE, sizePerUnit: 5000 })).toBe(5);
    expect(startQuantity('unit', TUBE)).toBe(1);
    expect(startQuantity('measure', PIECE)).toBe(1);
  });

  it('starts a count at what the shelf holds, in what it is counted in', () => {
    const rest = { ...TUBE, qtyMilli: 666.666667 };
    expect(startQuantity('unit', rest, 'adjust')).toBeCloseTo(0.667, 6);
    expect(startQuantity('measure', rest, 'adjust')).toBe(20);
  });
});

describe('the stock after a movement (`clinic-stock.md:97, 237`)', () => {
  const units = (milli: number) => ({ mode: 'unit' as const, milli });
  const measure = (milli: number) => ({ mode: 'measure' as const, milli });

  it('adds a receipt, sets a count and takes out the rest — never below zero', () => {
    expect(stockAfter('received', TUBE, units(1000))).toBe(4000);
    expect(stockAfter('received', TUBE, measure(15_000))).toBe(3500);
    expect(stockAfter('adjust', TUBE, units(2500))).toBe(2500);
    expect(stockAfter('adjust', TUBE, measure(45_000))).toBe(1500);
    expect(stockAfter('used', TUBE, units(1000))).toBe(2000);
    expect(stockAfter('damaged', TUBE, units(5000))).toBe(0);
  });

  it('flags taking out more than the shelf holds — not a receipt or a count', () => {
    expect(exceedsStock('used', TUBE, units(3500))).toBe(true);
    expect(exceedsStock('used', TUBE, units(3000))).toBe(false);
    expect(exceedsStock('used', TUBE, measure(90_000))).toBe(false);
    expect(exceedsStock('used', TUBE, measure(90_001))).toBe(true);
    expect(exceedsStock('received', TUBE, units(9000))).toBe(false);
    expect(exceedsStock('adjust', TUBE, units(9000))).toBe(false);
  });

  it('three times 10 g of a 30 g tube, and six times 1 ml of a 6 ml kit, end at zero (bug 60)', () => {
    /** A balance as the API sends it back: nine decimals of a unit. */
    const wire = (milli: number) =>
      toMilli(Math.round(milli * 1_000_000) / 1_000_000_000);
    let tube = { ...TUBE, qtyMilli: 1000 };
    const lefts = [1, 2, 3].map(() => {
      expect(exceedsStock('used', tube, measure(10_000))).toBe(false);
      tube = { ...tube, qtyMilli: wire(stockAfter('used', tube, measure(10_000))) };
      return measuredQuantity(tube.qtyMilli, tube.sizePerUnit);
    });
    expect(lefts).toEqual([20, 10, 0]);
    expect(tube.qtyMilli).toBe(0);

    let kit = { qtyMilli: 1000, sizePerUnit: 6000 };
    for (let use = 1; use <= 6; use += 1) {
      expect(exceedsStock('used', kit, measure(1000))).toBe(false);
      kit = { ...kit, qtyMilli: wire(stockAfter('used', kit, measure(1000))) };
    }
    expect(kit.qtyMilli).toBe(0);
    expect(exceedsStock('used', kit, measure(1000))).toBe(true);
  });

  it('counting what is on screen changes nothing', () => {
    const rest = { ...TUBE, qtyMilli: 666.666667 };
    expect(
      stockAfter('adjust', rest, amountOf('0.67', 'unit', rest, 'adjust')),
    ).toBeCloseTo(666.666667, 6);
    expect(
      stockAfter('adjust', rest, amountOf('20', 'measure', rest, 'adjust')),
    ).toBeCloseTo(666.666667, 6);
  });
});

describe('"Used for" (`clinic-stock.md:96`)', () => {
  it('offers the five treatments, each in its name’s tone', () => {
    expect(TREATMENTS.map((treatment) => treatment.name)).toEqual([
      'LHR',
      'Peel',
      'Facial',
      'Mole removal',
      'General',
    ]);
    for (const treatment of TREATMENTS) {
      expect(treatmentTone(treatment)).toBe(treatmentTone({ ...treatment }));
    }
  });
});
