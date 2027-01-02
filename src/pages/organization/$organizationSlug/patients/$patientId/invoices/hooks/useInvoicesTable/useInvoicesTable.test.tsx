import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { downloadCsv } from '@/lib/csv.ts';
import type { InvoiceRecord } from '@/shared/api/app/invoices-contracts.ts';
import { exportTableCsv } from '@/shared/components/DataTable/data-table-csv.ts';
import { useDevicePrefsStore } from '@/shared/store/useDevicePrefsStore/index.ts';
import { invoiceRecord } from '@/tests/utils/payments-doubles.ts';

import { useInvoicesTable } from './useInvoicesTable.tsx';

vi.mock('@/lib/csv.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  downloadCsv: vi.fn(),
}));

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Kavya Mehta's consultation #5 (₹500, ₹400 paid, ₹100 due) and a clinic invoice paid in full. */
const CONSULTATION = invoiceRecord();
const LHR = invoiceRecord({
  id: 'invc_lhrfullface0000000000',
  seq: 6,
  type: 'clinic',
  items: [
    {
      ...invoiceRecord().items[0]!,
      id: 'iitm_lhr00000000000000000',
      name: 'LHR Full Face',
    },
    {
      ...invoiceRecord().items[0]!,
      id: 'iitm_peel0000000000000000',
      name: 'Research Peel',
    },
  ],
  total: 4800.5,
  paid: 4800.5,
  due: 0,
  status: 'paid',
  remark: null,
});
/** Invoice 2026-27/0046: ₹5,500 paid in cash, then all of it given back by a credit note (D93). */
const REFUNDED = invoiceRecord({
  id: 'invc_refunded00000000000',
  seq: 78,
  type: 'clinic',
  total: 5500,
  paid: 0,
  refunded: 5500,
  due: 0,
  status: 'paid',
});
/** ₹5,500 paid, ₹1,000 of it given back. */
const PART_REFUNDED = invoiceRecord({
  id: 'invc_partrefund000000000',
  seq: 79,
  type: 'clinic',
  total: 5500,
  paid: 4500,
  refunded: 1000,
  due: 0,
  status: 'paid',
});
/** ₹5,500 billed, nothing paid. */
const UNPAID = invoiceRecord({
  id: 'invc_unpaid0000000000000',
  seq: 80,
  type: 'clinic',
  total: 5500,
  paid: 0,
  due: 5500,
  status: 'unpaid',
});
const ROWS: InvoiceRecord[] = [LHR, CONSULTATION];

beforeEach(() => {
  useDevicePrefsStore.setState({ hiddenColumns: {} });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => client.clear());

/** A column's accessor and fold for a row, read through the table. */
function readers() {
  const { result } = renderHook(() => useInvoicesTable(ROWS), { wrapper });
  const column = (id: string) => result.current.getColumn(id);
  return {
    read: (id: string, row: InvoiceRecord) => column(id)?.accessorFn?.(row, 0),
    fold: (id: string, row: InvoiceRecord) =>
      column(id)?.columnDef.meta?.foldValue?.(row),
  };
}

/** A column's cell for a row, as the table renders it (the cells read `row.original` alone). */
function cellOf(id: string, row: InvoiceRecord): ReactNode {
  const { result } = renderHook(() => useInvoicesTable(ROWS), { wrapper });
  const cell = result.current.getColumn(id)?.columnDef.cell;
  return typeof cell === 'function' ? cell({ row: { original: row } } as never) : null;
}

describe('useInvoicesTable (H:4748)', () => {
  it('lays out Invoice · Items · Team · Bill · Paid / due · Status · Date, Team hidden', () => {
    const { result } = renderHook(() => useInvoicesTable(ROWS), { wrapper });
    const table = result.current;
    expect(table.getAllLeafColumns().map((column) => column.id)).toEqual([
      'invoice',
      'items',
      'team',
      'bill',
      'paid',
      'status',
      'date',
    ]);
    expect(table.getVisibleLeafColumns().map((column) => column.id)).not.toContain(
      'team',
    );
    expect(table.getColumn('items')?.columnDef.meta?.primary).toBe(true);
    expect(table.getColumn('bill')?.columnDef.meta?.align).toBe('end');
  });

  it('folds the number with the type, and the server’s status with its dot', () => {
    const { read, fold } = readers();
    expect(fold('invoice', CONSULTATION)).toEqual({
      value: '#5, Consultation',
      dotClassName: expect.stringMatching(/^bg-tone-/),
    });
    expect(fold('status', CONSULTATION)).toEqual({
      value: 'Partly paid',
      dotClassName: expect.stringMatching(/^bg-tone-butter/),
    });
    expect(fold('status', LHR)).toMatchObject({ value: 'Paid' });
    expect(fold('team', CONSULTATION)).toBeNull();
    expect(read('items', LHR)).toBe('LHR Full Face, Research Peel');
  });

  it('reads the bill and what is paid in rupees as the API sends them', () => {
    const { read } = readers();
    expect(read('bill', CONSULTATION)).toBe('₹500');
    expect(read('paid', CONSULTATION)).toBe('₹400');
    expect(read('bill', LHR)).toBe('₹4,800.50');
  });

  it('folds Paid / due with both amounts — never a lone "₹0" (bug 200)', () => {
    const { fold } = readers();
    expect(fold('paid', CONSULTATION)).toBe('₹100 due · ₹400 paid');
    // Nothing paid: only what is due, never "₹0 paid".
    expect(fold('paid', UNPAID)).toBe('₹5,500 due');
    expect(fold('paid', LHR)).toBe('₹4,800.50 paid · nothing due');
  });

  it('leads the folded Paid / due with what is still due, so a cut line never hides it', () => {
    const { fold } = readers();
    // A partly paid bill: 1280px with the Activity panel open cuts the line's end ("₹1,000 paid · ₹1…").
    const partlyPaid = invoiceRecord({
      id: 'invc_partlypaid000000000',
      seq: 82,
      total: 16500,
      paid: 1000,
      due: 15500,
      status: 'partial',
    });
    expect(fold('paid', partlyPaid)).toMatch(/^₹15,500 due · /);
    expect(fold('paid', partlyPaid)).toBe('₹15,500 due · ₹1,000 paid');
    // A partly refunded bill that still owes.
    const refundedOwing = invoiceRecord({
      ...PART_REFUNDED,
      total: 5000,
      paid: 2000,
      refunded: 1000,
      due: 2000,
      status: 'partial',
    });
    expect(fold('paid', refundedOwing)).toMatch(/^₹2,000 due · /);
    // Paid back in full yet still owing (paid 0 after the refund): the due leads too.
    const refundedInFullOwing = invoiceRecord({
      ...PART_REFUNDED,
      total: 3000,
      paid: 0,
      refunded: 1000,
      due: 3000,
      status: 'unpaid',
    });
    expect(fold('paid', refundedInFullOwing)).toBe('₹3,000 due · ₹1,000 refunded');
    // Nothing due keeps its order: the paid amount, then "nothing due".
    expect(fold('paid', LHR)).toBe('₹4,800.50 paid · nothing due');
    expect(fold('paid', PART_REFUNDED)).toBe(
      '₹4,500 paid · ₹1,000 refunded · nothing due',
    );
  });

  it('folds a zero-total bill to "Nothing due" alone — never "₹0 paid", in the fold and the CSV', () => {
    const free = invoiceRecord({
      id: 'invc_freeconsult00000000',
      seq: 81,
      total: 0,
      paid: 0,
      due: 0,
      status: 'paid',
    });
    expect(readers().fold('paid', free)).toBe('Nothing due');
    const { result } = renderHook(() => useInvoicesTable([free]), { wrapper });
    exportTableCsv({ table: result.current, rows: [free], fileName: 'invoices.csv' });
    const [, csv] = vi.mocked(downloadCsv).mock.lastCall ?? [];
    expect(csv).toContain('Nothing due');
    expect(csv).not.toContain('₹0 paid');
  });

  it('says Refunded for a bill whose money was all given back, Part refunded for some (bug 197)', () => {
    const { read, fold } = readers();
    expect(read('status', REFUNDED)).toBe('Refunded');
    expect(fold('status', REFUNDED)).toEqual({
      value: 'Refunded',
      dotClassName: expect.stringMatching(/^bg-tone-plum/),
    });
    expect(read('status', PART_REFUNDED)).toBe('Part refunded');
    expect(fold('status', PART_REFUNDED)).toMatchObject({ value: 'Part refunded' });
    // A paid bill with nothing given back, and a part-paid one, keep the server's word.
    expect(read('status', LHR)).toBe('Paid');
    expect(read('status', CONSULTATION)).toBe('Partly paid');
    expect(fold('paid', REFUNDED)).toBe('₹5,500 refunded · nothing due');
  });

  it('shows the amount given back beside Paid / due, folded and in the cell (bug 197)', () => {
    const { fold } = readers();
    expect(fold('paid', PART_REFUNDED)).toBe(
      '₹4,500 paid · ₹1,000 refunded · nothing due',
    );
    // A refund on a bill that still owes: Part refunded, its due still shown.
    const owing = invoiceRecord({
      ...PART_REFUNDED,
      total: 5000,
      paid: 2000,
      refunded: 1000,
      due: 2000,
      status: 'partial',
    });
    expect(fold('paid', owing)).toBe('₹2,000 due · ₹2,000 paid · ₹1,000 refunded');
    expect(readers().read('status', owing)).toBe('Part refunded');
    const { getByText } = render(
      <>
        {[PART_REFUNDED, REFUNDED].map((invoice) => (
          <div key={invoice.id}>{cellOf('paid', invoice)}</div>
        ))}
      </>,
      { wrapper },
    );
    expect(getByText('₹1,000 refunded · nothing due')).toBeInTheDocument();
    expect(getByText('₹5,500 refunded · nothing due')).toBeInTheDocument();
  });

  it('exports the amount given back in the Paid / due column of the CSV (bug 197)', () => {
    const { result } = renderHook(() => useInvoicesTable([PART_REFUNDED]), { wrapper });
    exportTableCsv({
      table: result.current,
      rows: [PART_REFUNDED],
      fileName: 'invoices.csv',
    });
    const [, csv] = vi.mocked(downloadCsv).mock.lastCall ?? [];
    expect(csv).toContain('₹4,500 paid · ₹1,000 refunded · nothing due');
  });
});
