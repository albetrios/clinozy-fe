import { describe, expect, it } from 'vitest';

import { STOCK_CATEGORY_VALUES } from '@/shared/api/app/app-schema.ts';

import { STOCK_MOVEMENT_KINDS, STOCK_PURCHASE_STATUSES } from '../stock.search.ts';
import {
  balanceMilli,
  balanceText,
  countedMilliOf,
  fromMilli,
  isBalance,
  measuredQuantity,
  reorderUnits,
  runwayOf,
  runwayTone,
  STOCK_CATEGORY_TONES,
  STOCK_MOVEMENT_TONES,
  STOCK_PURCHASE_STATUS_TONES,
  stockBarPercent,
  toMilli,
} from './stock-units.ts';

describe('the stock arithmetic (KICKOFF §6.8 Data)', () => {
  it('stores quantities ×1000', () => {
    expect(toMilli(1.5)).toBe(1500);
    // A balance keeps the API's nine decimals.
    expect(toMilli(0.666666667)).toBeCloseTo(666.666667, 6);
    expect(toMilli(0.1 + 0.2)).toBe(300);
    expect(fromMilli(2500)).toBe(2.5);
  });

  it('fills the bar to stock ÷ maximum, capped', () => {
    expect(stockBarPercent(3000, 10)).toBe(30);
    expect(stockBarPercent(5000, 4)).toBe(100);
    expect(stockBarPercent(1000, 0)).toBe(100);
    expect(stockBarPercent(0, 0)).toBe(0);
  });

  it('measures a stock in its contents: 3 tubes of 30 g are 90 g', () => {
    expect(measuredQuantity(3000, 30_000)).toBe(90);
    expect(measuredQuantity(1500, 50_000)).toBe(75);
    expect(measuredQuantity(3000, null)).toBeNull();
    // 20 g left of a 30 g tube, 1 ml of a 6 ml kit: no rounding rest (bug 60).
    expect(measuredQuantity(toMilli(0.666666667), 30_000)).toBe(20);
    expect(measuredQuantity(toMilli(0.166666667), 6000)).toBe(1);
  });

  it('knows a typed figure as the balance, to three decimals or as the screens show it', () => {
    const tube = { qtyMilli: 666.666667, sizePerUnit: 30_000 };
    expect(balanceMilli('unit', tube)).toBe(667);
    expect(balanceMilli('measure', tube)).toBe(20_000);
    expect(isBalance(667, tube)).toBe(true);
    expect(isBalance(670, tube)).toBe(true);
    expect(isBalance(660, tube)).toBe(false);
    expect(isBalance(20_000, tube, 'measure')).toBe(true);
    expect(isBalance(19_000, tube, 'measure')).toBe(false);
    // 20.7945 g is shown as "20.8 g": typing that uses all of it.
    const small = { qtyMilli: 4621, sizePerUnit: 4500 };
    expect(isBalance(20_800, small, 'measure')).toBe(true);
    expect(isBalance(20_795, small, 'measure')).toBe(true);
    expect(isBalance(20_700, small, 'measure')).toBe(false);
    // A unit is shown from its exact balance, rounded once: 0.3345 tube is "0.33".
    expect(isBalance(340, { qtyMilli: 334.5, sizePerUnit: null })).toBe(false);
    // Nothing counted is a change while anything is left.
    expect(isBalance(0, { qtyMilli: 4, sizePerUnit: null })).toBe(false);
    expect(isBalance(0, { qtyMilli: 0.2, sizePerUnit: 5_000_000 })).toBe(false);
    expect(isBalance(0, { qtyMilli: 0, sizePerUnit: null })).toBe(true);
  });

  it('rounds a measure as the server does, a product just under a half too', () => {
    const cream = { qtyMilli: toMilli(0.29628), sizePerUnit: 12_500 };
    expect(balanceMilli('measure', cream)).toBe(3704);
    expect(measuredQuantity(cream.qtyMilli, cream.sizePerUnit)).toBeCloseTo(3.704, 9);
  });

  it('copies a balance into a count box and reads the same one back', () => {
    const copied = (qtyMilli: number) => {
      const item = { qtyMilli, sizePerUnit: null };
      const text = balanceText(item);
      return [text, isBalance(countedMilliOf(text), item)];
    };
    expect(copied(3000)).toEqual(['3', true]);
    expect(copied(666.666667)).toEqual(['0.667', true]);
    expect(copied(0)).toEqual(['0', true]);
    // 1 ml left of a 5 litre can.
    expect(copied(0.2)).toEqual(['0.0002', true]);
  });

  it('says the server’s runway in days, then weeks', () => {
    expect(runwayOf(0)).toEqual({ kind: 'days', count: 0 });
    expect(runwayOf(5)).toEqual({ kind: 'days', count: 5 });
    expect(runwayOf(7)).toEqual({ kind: 'days', count: 7 });
    expect(runwayOf(42)).toEqual({ kind: 'weeks', count: 6 });
    expect(runwayOf(186)).toEqual({ kind: 'weeks', count: 27 });
    expect(runwayOf(null)).toEqual({ kind: 'none' });
  });

  it('tones the runway: a week blush, three butter, longer sage, no usage plain', () => {
    expect([0, 7, 8, 21, 22].map(runwayTone)).toEqual([
      'blush',
      'blush',
      'butter',
      'butter',
      'sage',
    ]);
    expect(runwayTone(null)).toBeNull();
  });

  it('reorders up to the maximum, at least one', () => {
    expect(reorderUnits(6000, 20)).toBe(14);
    expect(reorderUnits(1500, 4)).toBe(3);
    expect(reorderUnits(20_000, 20)).toBe(1);
    expect(reorderUnits(999.999999, 4)).toBe(3);
  });

  it('tones every category, movement type and purchase status the API has', () => {
    expect(Object.keys(STOCK_CATEGORY_TONES).sort()).toEqual(
      [...STOCK_CATEGORY_VALUES].sort(),
    );
    expect(Object.keys(STOCK_MOVEMENT_TONES)).toEqual([...STOCK_MOVEMENT_KINDS]);
    expect(Object.keys(STOCK_PURCHASE_STATUS_TONES)).toEqual([
      ...STOCK_PURCHASE_STATUSES,
    ]);
    expect(STOCK_MOVEMENT_TONES.opening).toBe('mint');
  });
});
