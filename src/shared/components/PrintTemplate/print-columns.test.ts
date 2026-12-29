import { describe, expect, it } from 'vitest';

import { planPrintColumns, type PrintColumn, printTextWidth } from './print-columns.ts';

/** A small table: a name that gives its room, a count, and two amounts; 100mm to share. */
const COLUMNS: readonly PrintColumn[] = [
  { width: 50, start: 4, end: 1, align: 'start', wraps: true, minimum: 30 },
  { width: 15, start: 0, end: 0, align: 'center' },
  { width: 15, start: 0, end: 2, align: 'end' },
  { start: 0, end: 4, align: 'end' },
];
const HEADER = ['Item', 'Qty', 'GST', 'Net'];

const planOf = (...rows: string[][]) =>
  planPrintColumns({ columns: COLUMNS, header: HEADER, rows, tableWidth: 100 });

const total = (widths: readonly number[]) =>
  widths.reduce((whole, width) => whole + width, 0);

describe('printTextWidth', () => {
  it('is never less than Arial’s own width, and close to it', () => {
    // Digits 0.556em, comma and period 0.278em, at 3.25mm.
    const arial = (8 * 0.556 + 3 * 0.278) * 3.25;
    expect(printTextWidth('999,999.99'.replace('.', ',.'))).toBeGreaterThanOrEqual(arial);
    expect(printTextWidth('999,999.99')).toBeLessThan(arial * 1.05);
  });

  it('takes a direction mark for nothing and an unknown letter for a wide one', () => {
    expect(printTextWidth('\u200f1')).toBe(printTextWidth('1'));
    expect(printTextWidth('৯')).toBeGreaterThan(printTextWidth('9'));
  });
});

describe('planPrintColumns', () => {
  it('keeps the design’s widths while the figures are clear of each other', () => {
    expect(planOf(['PEEL', '1', '₹630.00', '₹4,130.00'])).toEqual({
      widths: [50, 15, 15, 20],
      scale: 1,
    });
  });

  it('widens only the columns that touch, from the item name', () => {
    const { widths, scale } = planOf(['PEEL', '1', '₹27,000.00', '₹1,77,000.00']);
    expect(scale).toBe(1);
    expect(widths[0]).toBeLessThan(50);
    expect(widths[0]).toBeGreaterThan(30);
    expect(widths[1]).toBe(15);
    expect(widths[2]).toBeGreaterThan(printTextWidth('₹27,000.00') + 2);
    expect(widths[3]).toBeGreaterThan(printTextWidth('₹1,77,000.00') + 4);
    expect(total(widths)).toBeCloseTo(100);
  });

  it('widens a column its figure runs out of, though no neighbour is near', () => {
    const { widths } = planOf(['PEEL', '1', '18.00% incl.', '₹1.00']);
    expect(widths[2]).toBeGreaterThan(printTextWidth('18.00% incl.') + 2);
    expect(widths[3]).toBe(20);
  });

  it('takes what other columns leave empty once the name is at its least', () => {
    const { widths, scale } = planOf(['PEEL', '1', '₹9,99,99,999.99', '₹9,99,99,999.99']);
    expect(scale).toBe(1);
    expect(widths[0]).toBeCloseTo(30);
    expect(widths[1]).toBeLessThan(15);
    expect(widths[1]).toBeGreaterThan(printTextWidth('Qty'));
    expect(total(widths)).toBeCloseTo(100);
  });

  it('prints the figures smaller only when no room is left', () => {
    const { widths, scale } = planOf([
      'PEEL',
      '1',
      'INR 9,999,999,999.99',
      'INR 9,999,999,999.99',
    ]);
    expect(scale).toBeLessThan(1);
    expect(widths[0]).toBeCloseTo(30);
    expect(total(widths)).toBeCloseTo(100);
  });

  it('widens a column that wraps for a word it would break, up to its widest', () => {
    const pack: PrintColumn = {
      width: 17,
      start: 0.75,
      end: 0.75,
      align: 'center',
      wraps: true,
      widest: 20,
    };
    const widthFor = (word: string) =>
      planPrintColumns({
        columns: [
          { width: 50, start: 0, end: 0, align: 'start', wraps: true, minimum: 30 },
          pack,
          {},
        ].map((column) => ({ start: 0, end: 4, align: 'end' as const, ...column })),
        header: ['Item', 'Size', 'Net'],
        rows: [['PEEL', word, '₹1.00']],
        tableWidth: 100,
      }).widths[1];
    expect(widthFor('10 TABLETS')).toBe(17);
    expect(widthFor('10 CAPSULES')).toBeGreaterThan(printTextWidth('CAPSULES'));
    expect(widthFor('EFFERVESCENTGRANULES')).toBe(20);
  });

  it('never widens the name, whose text wraps', () => {
    expect(planOf(['A'.repeat(90), '1', '₹1.00', '₹1.00']).widths).toEqual([
      50, 15, 15, 20,
    ]);
  });
});
