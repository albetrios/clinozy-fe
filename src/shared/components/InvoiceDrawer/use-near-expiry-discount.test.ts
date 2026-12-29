import { act, renderHook } from '@testing-library/react';
import { useForm, useWatch } from 'react-hook-form';
import { describe, expect, it } from 'vitest';

import { medicineRow } from '@/tests/utils/medical-doubles.ts';

import type { InvoiceFormValues } from './invoice-form.ts';
import { lineFromCatalog, medicineCatalogItem } from './invoice-lines.ts';
import { useNearExpiryDiscount } from './use-near-expiry-discount.ts';

const entry = medicineCatalogItem(
  medicineRow({
    stockParts: { sellable: 12, expired: 0, nearExpiry: 2 },
    nearExpiryDiscountPct: 20,
  }),
);
const catalog = { byKey: new Map([[entry.key, entry]]) };

function renderSale() {
  return renderHook(() => {
    const form = useForm<InvoiceFormValues>({
      defaultValues: { items: [lineFromCatalog(entry)] },
    });
    const items = useWatch({ control: form.control, name: 'items' });
    useNearExpiryDiscount(form, items, catalog);
    return { form, discount: items[0]?.discountPct };
  });
}

describe('useNearExpiryDiscount', () => {
  it('takes the discount off when a fresh pack joins the line, and puts it back when it leaves', () => {
    const { result } = renderSale();
    expect(result.current.discount).toBe(20);
    act(() => result.current.form.setValue('items.0.qty', 3));
    expect(result.current.discount).toBe(0);
    act(() => result.current.form.setValue('items.0.qty', 2));
    expect(result.current.discount).toBe(20);
  });

  it('never touches a discount someone typed, whatever it was filled with before', () => {
    const { result } = renderSale();
    const { form } = result.current;
    act(() => form.setValue('items.0.qty', 3));
    // Typed: the very figure a line of two would be filled with, on a line of three
    act(() => {
      form.setValue('items.0.autoDiscount', false);
      form.setValue('items.0.discountPct', 20);
    });
    expect(result.current.discount).toBe(20);
    act(() => form.setValue('items.0.discountPct', 0));
    act(() => form.setValue('items.0.qty', 2));
    expect(result.current.discount).toBe(0);
  });

  it('leaves an untouched sale untouched', () => {
    const { result } = renderSale();
    act(() => result.current.form.setValue('items.0.qty', 3));
    expect(result.current.discount).toBe(0);
    expect(result.current.form.getFieldState('items.0.discountPct').isDirty).toBe(false);
  });
});
