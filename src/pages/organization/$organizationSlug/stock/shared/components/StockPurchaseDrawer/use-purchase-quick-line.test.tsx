import { renderHook } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';

import { stockItemRow } from '@/tests/utils/stock-doubles.ts';

import type { StockPurchaseFormValues } from './stock-purchase-form.ts';

const items = vi.hoisted(() => ({ data: [] as unknown[] }));
vi.mock('../../hooks/useStockLists/index.ts', () => ({
  useStockItemCatalogue: () => ({ data: items.data, isPending: false, isError: false }),
}));
vi.mock('../../hooks/useStockWrites/index.ts', () => ({
  useQuickCreateStockItem: () => ({ mutateAsync: vi.fn() }),
}));

import { usePurchaseQuickLine } from './use-purchase-quick-line.ts';

describe('usePurchaseQuickLine — item and quantity (bug 52)', () => {
  it('buys thirty when only another item’s name has a 30', () => {
    items.data = [
      stockItemRow({ name: 'Soframycin 30 gm' }),
      stockItemRow({ id: 'sitm_gauze0000000000000000', name: 'Gauze swabs' }),
    ];
    const { result } = renderHook(() => {
      const form = useForm<StockPurchaseFormValues>();
      return usePurchaseQuickLine({
        form,
        lines: [],
        vendorId: null,
        testId: 'purchase',
      });
    });
    const line = (text: string) => {
      const { words, values } = result.current.parse(text);
      return [result.current.matches(words)[0]?.label, values.qty];
    };
    expect(line('gauze 30')).toEqual(['Gauze swabs', 30]);
    expect(line('soframycin 30')).toEqual(['Soframycin 30 gm', undefined]);
    expect(line('soframycin 30 2')).toEqual(['Soframycin 30 gm', 2]);
  });
});
