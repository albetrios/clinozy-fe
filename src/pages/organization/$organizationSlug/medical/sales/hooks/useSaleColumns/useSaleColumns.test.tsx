import { flexRender } from '@tanstack/react-table';
import { render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import { lri } from '@/tests/utils/bidi-marks.ts';
import { paidSaleRow, saleRow } from '@/tests/utils/medical-doubles.ts';

import type { SaleRow } from '../../../shared/medical-contracts.ts';
import { useSaleColumns } from './useSaleColumns.tsx';

/** A paid sale a pack of which came back for `amount` rupees. */
const returnedSale = (amount: number) =>
  paidSaleRow({
    status: 'returned',
    returned: amount,
    returns: [
      {
        id: 'msrt_back00000000000000000',
        reason: 'unused',
        refundMode: 'cash',
        note: null,
        amount,
        creditNoteId: amount > 0 ? 'icn_back00000000000000000' : null,
        pendingCreditId: null,
        items: [
          {
            invoiceItemId: 'iitm_line00000000000000000',
            qty: 1,
            amount,
            restocked: true,
          },
        ],
        returnedById: null,
        at: '2026-10-11T05:30:00.000Z',
      },
    ],
  });

/** The Status cell of one sale. */
function StatusCell({ sale }: { sale: SaleRow }) {
  const cell = useSaleColumns().find((column) => column.id === 'status')?.cell;
  return <>{flexRender(cell, { row: { original: sale } } as never)}</>;
}

describe('useSaleColumns', () => {
  it('lays out the Sales columns with Margin hidden', () => {
    const { result } = renderHook(() => useSaleColumns());
    expect(result.current.map((column) => column.id)).toEqual([
      'seq',
      'customer',
      'medicines',
      'bill',
      'margin',
      'status',
      'when',
    ]);
    expect(result.current.find((column) => column.id === 'margin')?.meta).toMatchObject({
      defaultHidden: true,
      track: '100px',
    });
  });

  it('folds a sale into its meta line — the API’s rupees and its server-read margin', () => {
    const { result } = renderHook(() => useSaleColumns());
    const fold = (id: string, sale = saleRow()) =>
      result.current.find((column) => column.id === id)?.meta?.foldValue?.(sale);
    expect(fold('seq')).toBe('#978');
    expect(fold('bill')).toBe('₹1,300');
    // The margin keeps its percent, the cell's second line; the file keeps the rupees.
    expect(fold('margin')).toBe('₹460 · 35%');
    expect(fold('status')).toMatchObject({ value: 'Unpaid' });
    expect(fold('when')).toMatch(/\d/);
    const exported = (id: string, sale = saleRow()) =>
      result.current.find((column) => column.id === id)?.meta?.exportValue?.(sale);
    expect(exported('margin')).toBe('₹460');
  });

  it('folds the batches and a return into the meta line, not into the file', () => {
    const { result } = renderHook(() => useSaleColumns());
    const column = (id: string) => result.current.find((entry) => entry.id === id)?.meta;
    const sale = saleRow();
    const batchNo = sale.lines[0]?.batchNo ?? '';
    const medicines = column('medicines');
    expect(medicines?.foldValue?.(sale)).toContain(lri(batchNo));
    expect(medicines?.exportValue?.(sale)).not.toContain(batchNo);
    const returned = returnedSale(650);
    expect(column('bill')?.foldValue?.(returned)).toMatch(/ · .*650/);
    expect(column('bill')?.exportValue?.(returned)).not.toContain(' · ');
  });

  it('keeps each batch number whole after its label (right to left)', () => {
    const { result } = renderHook(() => useSaleColumns());
    const cell = result.current.find((column) => column.id === 'medicines')?.cell;
    const original = saleRow();
    render(<>{(cell as (context: unknown) => ReactNode)({ row: { original } })}</>);
    const batchNo = original.lines[0]?.batchNo ?? '';
    expect(batchNo).not.toBe('');
    expect(screen.getByText(/^Batches: /)).toHaveTextContent(lri(batchNo));
  });

  it('reads Returned before Paid once something came back', () => {
    const { result } = renderHook(() => useSaleColumns());
    const returned = returnedSale(650);
    const status = result.current.find((column) => column.id === 'status');
    expect(status?.meta?.foldValue?.(returned)).toMatchObject({
      value: 'Returned, Paid',
    });
  });

  it.each([
    [650, '₹650 refunded'],
    [0, 'Nothing to refund'],
  ])(
    'says what a return of ₹%i gave back on its Returned pill',
    async (amount, words) => {
      render(<StatusCell sale={returnedSale(amount)} />);
      await userEvent.setup().hover(screen.getByText('Returned'));
      expect(await screen.findByRole('tooltip')).toHaveTextContent(words);
    },
  );
});
