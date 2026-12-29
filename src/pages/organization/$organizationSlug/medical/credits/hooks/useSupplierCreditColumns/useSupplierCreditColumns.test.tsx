import { render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { supplierCreditRow } from '@/tests/utils/medical-doubles.ts';

import { useSupplierCreditColumns } from './useSupplierCreditColumns.tsx';

describe('useSupplierCreditColumns', () => {
  it('lays out the "From suppliers" columns, none sortable', () => {
    const { result } = renderHook(() => useSupplierCreditColumns());
    expect(result.current.map((column) => column.id)).toEqual([
      'credit',
      'supplier',
      'packs',
      'amount',
      'applied',
      'state',
      'since',
    ]);
    expect(result.current.every((column) => column.enableSorting === false)).toBe(true);
  });

  it('folds a credit into its meta line — rupees, packs, the state', () => {
    const { result } = renderHook(() => useSupplierCreditColumns());
    const fold = (id: string, credit = supplierCreditRow()) =>
      result.current.find((column) => column.id === id)?.meta?.foldValue?.(credit);
    expect(fold('packs')).toBe('2 packs');
    expect(fold('amount')).toBe('₹840');
    expect(fold('applied')).toBeNull();
    expect(fold('state')).toMatchObject({ value: 'Open' });
    expect(fold('since')).toMatch(/\d/);
  });

  // fix-medicine-stock-returns, bug 10: 25 strips of a pack of ten read "25 packs".
  it('reads a loose medicine’s units as packs and loose — in the cell and, folded or exported, alike', () => {
    const { result } = renderHook(() => useSupplierCreditColumns());
    const column = result.current.find((entry) => entry.id === 'packs');
    const cellText = (credit: ReturnType<typeof supplierCreditRow>) => {
      const cell = column?.cell as unknown as (context: object) => ReactNode;
      return render(cell({ row: { original: credit } })).container.textContent;
    };
    const cases = [
      [25, 10, '2 packs + 5'],
      [20, 10, '2 packs'],
      [10, 10, '1 pack'],
      [5, 10, '5 loose'],
      [2, 1, '2 packs'],
      [1, 1, '1 pack'],
    ] as const;
    for (const [qty, unitsPerPack, words] of cases) {
      const credit = supplierCreditRow({ qty, unitsPerPack });
      expect(cellText(credit)).toBe(words);
      expect(column?.meta?.foldValue?.(credit)).toBe(words);
    }
    // Nothing of its own for the file: it writes the folded words.
    expect(column?.meta?.exportValue).toBeUndefined();
  });

  it('reads Adjusted with what was set off once the supplier’s orders took it', () => {
    const { result } = renderHook(() => useSupplierCreditColumns());
    const adjusted = supplierCreditRow({ applied: 840, status: 'adjusted' });
    const fold = (id: string) =>
      result.current.find((column) => column.id === id)?.meta?.foldValue?.(adjusted);
    expect(fold('applied')).toBe('₹840');
    expect(fold('state')).toMatchObject({ value: 'Adjusted' });
  });
});
