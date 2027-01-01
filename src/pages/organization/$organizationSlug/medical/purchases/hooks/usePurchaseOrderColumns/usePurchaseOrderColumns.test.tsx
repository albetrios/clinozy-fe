import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { purchaseOrderRow } from '@/tests/utils/medical-doubles.ts';

import { usePurchaseOrderColumns } from './usePurchaseOrderColumns.tsx';

describe('usePurchaseOrderColumns', () => {
  it('lays out the Purchases columns, the Total the phone key and the PO first in the meta', () => {
    const { result } = renderHook(() => usePurchaseOrderColumns());
    expect(result.current.map((column) => column.id)).toEqual([
      'seq',
      'supplier',
      'items',
      'date',
      'total',
      'stage',
    ]);
    const meta = (id: string) => result.current.find((column) => column.id === id)?.meta;
    expect(meta('total')).toMatchObject({ priority: 1, align: 'end' });
    expect(meta('seq')).toMatchObject({ priority: 5 });
    // The API sorts by PO, Date and Total only.
    const sortable = result.current.filter((column) => column.enableSorting !== false);
    expect(sortable.map((column) => column.id)).toEqual(['seq', 'date', 'total']);
  });

  it('folds an order into "#431, T-82370" and its stage — the API’s rupees', () => {
    const order = purchaseOrderRow();
    const { result } = renderHook(() => usePurchaseOrderColumns());
    const fold = (id: string) =>
      result.current.find((column) => column.id === id)?.meta?.foldValue?.(order);
    expect(fold('seq')).toBe('#431, T-82370');
    expect(fold('total')).toBe('₹4,236');
    // A part-paid order keeps what was paid beside its stage; the file keeps the stage.
    expect(fold('stage')).toMatchObject({ value: 'Received · ₹3,409 paid' });
    expect(
      result.current.find((column) => column.id === 'stage')?.meta?.exportValue?.(order),
    ).toBe('Received');
  });

  it('folds the items with their counts — the cell’s second line — not into the file', () => {
    const order = purchaseOrderRow();
    const { result } = renderHook(() => usePurchaseOrderColumns());
    const items = result.current.find((column) => column.id === 'items')?.meta;
    expect(items?.foldValue?.(order)).toBe('Azelaic gel 15g · 1 item · 1 free');
    expect(items?.exportValue?.(order)).toBe('Azelaic gel 15g');
  });

  it('folds an order not yet paid into its stage alone', () => {
    const order = purchaseOrderRow({ paid: 0 });
    const { result } = renderHook(() => usePurchaseOrderColumns());
    expect(
      result.current.find((column) => column.id === 'stage')?.meta?.foldValue?.(order),
    ).toMatchObject({ value: 'Received' });
  });

  it('folds an order without a supplier bill into its number alone, no dash', () => {
    const order = purchaseOrderRow({ seq: 4, supplierBillNo: null });
    const { result } = renderHook(() => usePurchaseOrderColumns());
    expect(
      result.current.find((column) => column.id === 'seq')?.meta?.foldValue?.(order),
    ).toBe('#4');
  });
});
