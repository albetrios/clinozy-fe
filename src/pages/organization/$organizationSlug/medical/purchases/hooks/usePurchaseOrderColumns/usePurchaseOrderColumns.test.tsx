import { render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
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
    expect(fold('stage')).toMatchObject({ value: 'Received' });
  });

  it('folds an order without a supplier bill into its number alone, no dash', () => {
    const order = purchaseOrderRow({ seq: 4, supplierBillNo: null });
    const { result } = renderHook(() => usePurchaseOrderColumns());
    expect(
      result.current.find((column) => column.id === 'seq')?.meta?.foldValue?.(order),
    ).toBe('#4');
  });

  describe('the Items column counts what came (bug 212)', () => {
    const [base] = purchaseOrderRow().lines;
    const lineOf = (overrides: Partial<NonNullable<typeof base>>) => ({
      ...(base as NonNullable<typeof base>),
      ...overrides,
    });
    /** PO #6: Adaferin came 6 of 10, Candid 10 + 2 free never came, Cetaphil came in full. */
    const six = purchaseOrderRow({
      seq: 6,
      lines: [
        lineOf({
          medicineName: 'Adaferin',
          qty: 10,
          free: 0,
          receivedQty: 6,
          receivedFree: 0,
          short: true,
        }),
        lineOf({
          medicineName: 'Candid',
          qty: 10,
          free: 2,
          received: false,
          receivedQty: null,
          receivedFree: null,
        }),
        lineOf({
          medicineName: 'Cetaphil',
          qty: 5,
          free: 0,
          receivedQty: 5,
          receivedFree: 0,
        }),
      ],
      itemCount: 3,
      freeCount: 2,
      total: 1600,
    });

    function itemsCell(order: ReturnType<typeof purchaseOrderRow>) {
      const { result } = renderHook(() => usePurchaseOrderColumns());
      const column = result.current.find((candidate) => candidate.id === 'items');
      const cell = column?.cell as (context: {
        row: { original: typeof order };
      }) => ReactNode;
      return render(<>{cell({ row: { original: order } })}</>).container;
    }

    it('reads "2 items · 1 did not arrive" — the free packs that never came are not counted', () => {
      const cell = itemsCell(six);
      expect(cell).toHaveTextContent('Adaferin, Candid, Cetaphil');
      expect(cell).toHaveTextContent('2 items · 1 did not arrive');
      expect(cell).not.toHaveTextContent('free');
    });

    it('the export names the medicines and says how many never came', () => {
      const { result } = renderHook(() => usePurchaseOrderColumns());
      const column = result.current.find((candidate) => candidate.id === 'items');
      const exportValue = (
        column?.meta as { exportValue?: (original: unknown) => unknown }
      )?.exportValue;
      expect(exportValue?.(six)).toBe(
        'Adaferin, Candid, Cetaphil — 2 items · 1 did not arrive',
      );
    });

    it('an order not received yet counts what was ordered', () => {
      const ordered = purchaseOrderRow({
        apiStage: 'ordered',
        stage: 'ordered',
        lines: six.lines.map((line) => ({
          ...line,
          received: null,
          receivedQty: null,
          receivedFree: null,
          short: false,
        })),
        itemCount: 3,
        freeCount: 2,
      });
      const cell = itemsCell(ordered);
      expect(cell).toHaveTextContent('3 items · 2 free');
      expect(cell).not.toHaveTextContent('did not arrive');
    });

    it('an order that came in full reads as before', () => {
      expect(itemsCell(purchaseOrderRow())).toHaveTextContent('1 item · 1 free');
    });
  });
});
