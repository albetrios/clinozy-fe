import { describe, expect, it } from 'vitest';

import {
  cellNumber,
  clampNumber,
  MONEY_DIGITS,
  MONEY_SCALE,
  numberFromText,
  paiseOfRupees,
  readQuantityText,
  readTypedNumber,
  rupeesOfPaise,
  textFromNumber,
} from './number-text.ts';

describe('readTypedNumber — money as it is written (bug 82)', () => {
  it.each([
    ['Rs. 1,500', '1500'],
    ['Rs.500', '500'],
    ['rs 1,00,000.55', '100000.55'],
    ['INR 1,500.50', '1500.50'],
    ['₹1,500', '1500'],
    ['1,500/-', '1500'],
    ['Rs. 1,500/-', '1500'],
    ['1500 rupees', '1500'],
    ['रु. 250', '250'],
    ['Amt.750', '750'],
    ['.5', '.5'],
  ])('reads %s as %s', (typed, text) => {
    expect(readTypedNumber(typed, 2, MONEY_DIGITS)).toEqual({ kind: 'figure', text });
  });

  it('reads lakhs however they are written, and never as 2', () => {
    expect(readTypedNumber('2.5 lacs', 2)).toMatchObject({ result: 250_000 });
    expect(readTypedNumber('2 lakh only', 2)).toMatchObject({ result: 200_000 });
    expect(readTypedNumber('2 lakh.', 2)).toMatchObject({ result: 200_000 });
    expect(readTypedNumber('5k only', 2)).toMatchObject({ result: 5000 });
    expect(readTypedNumber('2 lakh approx', 2)).toMatchObject({ why: 'number' });
  });

  it('works out a sum written with them', () => {
    expect(readTypedNumber('Rs. 1,500 + Rs. 300', 2)).toMatchObject({ result: 1800 });
    expect(readTypedNumber('Rs. 1.5k', 2)).toMatchObject({ result: 1500 });
  });
});

describe('readTypedNumber — a figure the field cannot hold (bugs 5, 91)', () => {
  it('refuses a part where only whole numbers are taken, as typed', () => {
    for (const typed of ['12.5', '12.', '2.50'])
      expect(readTypedNumber(typed, 0)).toEqual({
        kind: 'refused',
        typed,
        why: 'whole',
        open: false,
      });
  });

  it('counts only the digits before the point, and refuses one too many', () => {
    expect(readTypedNumber('9999999999.99', 2, MONEY_DIGITS)).toEqual({
      kind: 'figure',
      text: '9999999999.99',
    });
    expect(readTypedNumber('12345678901.5', 2, MONEY_DIGITS)).toEqual({
      kind: 'refused',
      typed: '12345678901.5',
      why: 'long',
      open: false,
    });
    expect(readTypedNumber('00000000001', 2, MONEY_DIGITS)).toMatchObject({
      kind: 'figure',
    });
    expect(readTypedNumber('999999L', 2, MONEY_DIGITS)).toMatchObject({ why: 'long' });
  });
});

describe('numberFromText — the value in the field’s own unit', () => {
  it('scales rupees to whole paise', () => {
    expect(numberFromText('180.5', MONEY_SCALE)).toBe(18_050);
    expect(numberFromText('0.29', MONEY_SCALE)).toBe(29);
    expect(numberFromText('1200', MONEY_SCALE)).toBe(120_000);
  });

  it('reads empty or a lone point as 0', () => {
    expect(numberFromText('', 1)).toBe(0);
    expect(numberFromText('.', MONEY_SCALE)).toBe(0);
  });

  it('keeps a plain number’s decimals to its places, whole by default', () => {
    expect(numberFromText('12.5', 1)).toBe(13);
    expect(numberFromText('12.5', 1, 2)).toBeCloseTo(12.5, 2);
    expect(numberFromText('12.345', 1, 2)).toBeCloseTo(12.35, 2);
  });
});

describe('textFromNumber — to its places', () => {
  it('shows at most the places given', () => {
    expect(textFromNumber(11.723163841807903, 1, 2)).toBe('11.72');
    expect(textFromNumber(10, 1, 2)).toBe('10');
    expect(textFromNumber(500_017, MONEY_SCALE, 2)).toBe('5000.17');
  });
});

describe('textFromNumber — the cell at rest', () => {
  it('is empty for 0, so the placeholder reads', () => {
    expect(textFromNumber(0, 1)).toBe('');
    expect(textFromNumber(0, MONEY_SCALE)).toBe('');
  });

  it('shows the plain figure, without grouping', () => {
    expect(textFromNumber(18_050, MONEY_SCALE)).toBe('180.5');
    expect(textFromNumber(120_000, MONEY_SCALE)).toBe('1200');
    expect(textFromNumber(15, 1)).toBe('15');
  });
});

describe('cellNumber and clampNumber', () => {
  it('reads anything but a finite number as 0', () => {
    expect(cellNumber(7)).toBe(7);
    expect(cellNumber('7')).toBe(0);
    expect(cellNumber(Number.NaN)).toBe(0);
    expect(cellNumber(undefined)).toBe(0);
  });

  it('holds a value between its bounds', () => {
    expect(clampNumber(0, 1, 999)).toBe(1);
    expect(clampNumber(1200, 1, 999)).toBe(999);
    expect(clampNumber(40, 1, 999)).toBe(40);
  });
});

describe('paiseOfRupees / rupeesOfPaise — clinozy-be’s rupees and the fields’ paise', () => {
  it('turns two-place rupees into whole paise, rounding the float', () => {
    expect(paiseOfRupees(4800.5)).toBe(480050);
    expect(paiseOfRupees(0.1 + 0.2)).toBe(30);
    expect(paiseOfRupees(-12.34)).toBe(-1234);
  });

  it('turns whole paise back into rupees with two places', () => {
    expect(rupeesOfPaise(480050)).toBeCloseTo(4800.5, 2);
    expect(rupeesOfPaise(30)).toBeCloseTo(0.3, 2);
    expect(rupeesOfPaise(1234.4)).toBeCloseTo(12.34, 2);
  });
});

describe('readTypedNumber — a figure, or a sum and its result (feat-write-less)', () => {
  it('sanitizes a plain figure as before', () => {
    expect(readTypedNumber('₹ 12,500.75', 2)).toEqual({
      kind: 'figure',
      text: '12500.75',
    });
    expect(readTypedNumber('abc', 2)).toEqual({ kind: 'figure', text: '' });
  });

  it('keeps a sum as typed and works it out to the field’s places', () => {
    expect(readTypedNumber('1500+300', 2)).toEqual({
      kind: 'sum',
      typed: '1500+300',
      result: 1800,
    });
    expect(readTypedNumber('1000/3', 2)).toMatchObject({ result: 333.33 });
    expect(readTypedNumber('1000/3', 0)).toMatchObject({ result: 333 });
    expect(readTypedNumber('1.5k', 0)).toMatchObject({ result: 1500 });
    expect(readTypedNumber('₹2 lakh', 2)).toMatchObject({
      typed: '2 lakh',
      result: 200_000,
    });
  });

  it('refuses a sum while it is unfinished or below zero — said once it is left', () => {
    for (const typed of ['1500+', '100-300', '-75'])
      expect(readTypedNumber(typed, 2)).toEqual({
        kind: 'refused',
        typed,
        why: 'number',
        open: true,
      });
  });
});

describe('readTypedNumber — nothing that changes the value is dropped', () => {
  it.each([
    ['1,500', '1500'],
    ['1,00,000.55', '100000.55'],
    ['1,234,567', '1234567'],
    ['12.5%', '12.5'],
    ['500 only', '500'],
    ['1,500/- only', '1500'],
    ['2.500', '2.50'],
    ['12.', '12.'],
    ['1 500', '1500'],
    ['5 kg', '5'],
    ['10 litres', '10'],
  ])('reads %s as %s', (typed, text) => {
    expect(readTypedNumber(typed, 2)).toEqual({ kind: 'figure', text });
  });

  it.each([
    ['1.500,50', 'number'],
    ['1.234.567', 'number'],
    ['1.5.5', 'number'],
    ['1e5', 'number'],
    ['1a5', 'number'],
    ['1500 200', 'number'],
    ['1500\t200', 'number'],
    ['5 kg + 3', 'number'],
    ['0,750', 'number'],
    ['2.509', 'places'],
  ])('refuses %s', (typed, why) => {
    expect(readTypedNumber(typed, 2)).toMatchObject({
      kind: 'refused',
      why,
      open: false,
    });
  });

  it('waits for a group being typed, and never reads 12,5 as 125', () => {
    for (const typed of ['12,', '12,5', '1,00,0'])
      expect(readTypedNumber(typed, 2)).toMatchObject({
        kind: 'refused',
        typed,
        why: 'number',
        open: true,
      });
    expect(readTypedNumber('12,5+300', 2)).toMatchObject({ kind: 'refused' });
  });
});

describe('readQuantityText — the whole typed quantity, never a cleaned copy (INV-001)', () => {
  it('reads whole counts, and parts of one to the places it keeps', () => {
    expect(readQuantityText('12', 0)).toEqual({ kind: 'figure', value: 12 });
    expect(readQuantityText(' 7 ', 0)).toEqual({ kind: 'figure', value: 7 });
    expect(readQuantityText('0.75', 3)).toEqual({ kind: 'figure', value: 0.75 });
    expect(readQuantityText('0,75', 3)).toEqual({ kind: 'figure', value: 0.75 });
    expect(readQuantityText('0,750', 3)).toEqual({ kind: 'figure', value: 0.75 });
    // Grouped as in a money box, never a part of one.
    expect(readQuantityText('1,250', 3)).toEqual({ kind: 'figure', value: 1250 });
    expect(readQuantityText('1.25', 3)).toEqual({ kind: 'figure', value: 1.25 });
    expect(readQuantityText('0.001', 3)).toEqual({ kind: 'figure', value: 0.001 });
    expect(readQuantityText('1.000', 3)).toEqual({ kind: 'figure', value: 1 });
    expect(readQuantityText('.5', 3)).toEqual({ kind: 'figure', value: 0.5 });
    expect(readQuantityText('2.', 3)).toEqual({ kind: 'figure', value: 2 });
    expect(readQuantityText('1,5', 3)).toEqual({ kind: 'figure', value: 1.5 });
  });

  it('never joins a part to the whole: 1.5, 0.5 and 1,5 are parts where only whole units go', () => {
    for (const typed of ['1.5', '0.5', '1,5', '0.75', '1.', '.'])
      expect(readQuantityText(typed, 0)).toEqual({ kind: 'fraction' });
  });

  it('refuses more places than kept, and anything that is not a figure', () => {
    expect(readQuantityText('0.0005', 3)).toEqual({ kind: 'places' });
    for (const typed of ['-1', '1.2.3', '1e3', '₹5', 'abc', '1 2'])
      expect(readQuantityText(typed, 3)).toEqual({ kind: 'malformed' });
  });

  it('reads nothing typed — or only the point that starts ".75" — as empty', () => {
    expect(readQuantityText('', 0)).toEqual({ kind: 'empty' });
    expect(readQuantityText('  ', 3)).toEqual({ kind: 'empty' });
    expect(readQuantityText('.', 3)).toEqual({ kind: 'empty' });
  });
});
