import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useLedgerTable } from '@/shared/hooks/useLedgerTable/index.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';

import { useCustomerCreditColumns } from './medical/credits/hooks/useCustomerCreditColumns/index.ts';
import { useSupplierCreditColumns } from './medical/credits/hooks/useSupplierCreditColumns/index.ts';
import { useMrColumns } from './medical/mrs/hooks/useMrColumns/index.ts';
import { usePurchaseOrderColumns } from './medical/purchases/hooks/usePurchaseOrderColumns/index.ts';
import { useSaleColumns } from './medical/sales/hooks/useSaleColumns/index.ts';
import { useOfferingsTable } from './offerings/hooks/useOfferingsTable/index.ts';
import { useOffersTable } from './offerings/offers/hooks/useOffersTable/index.ts';
import { useInvoicesTable } from './patients/$patientId/invoices/hooks/useInvoicesTable/index.ts';
import { usePatientPaymentsTable } from './patients/$patientId/payments/hooks/usePatientPaymentsTable/index.ts';
import { usePrescriptionsTable } from './patients/$patientId/prescriptions/hooks/usePrescriptionsTable/index.ts';
import { useReportsTable } from './patients/$patientId/reports/hooks/useReportsTable/index.ts';
import { useTreatmentsTable } from './patients/$patientId/treatments/hooks/useTreatmentsTable/index.ts';
import { useVisitsTable } from './patients/$patientId/visits/hooks/useVisitsTable/index.ts';
import { usePatientsTable } from './patients/hooks/usePatientsTable/index.ts';
import { useStockMovementColumns } from './stock/movements/hooks/useStockMovementColumns/index.ts';
import { useStockPurchaseColumns } from './stock/purchases/hooks/useStockPurchaseColumns/index.ts';
import { useTeamTable } from './users/hooks/useTeamTable/index.ts';

/** 18:30 on 29 December in the clinic; 08:00 in New York. */
const INSTANT = '2026-12-29T13:00:00.000Z';
const MOMENT = '2026-12-29 18:30';
const DAY = '2026-12-29';

interface Column {
  id?: string;
  meta?: { exportValue?: (original: unknown) => unknown };
}
interface Table {
  getAllLeafColumns: () => { columnDef: Column }[];
}
/** A hook that hands its columns, or the table over them. */
const columnsOf = (made: unknown): Column[] =>
  Array.isArray(made)
    ? (made as Column[])
    : (made as Table).getAllLeafColumns().map((column) => column.columnDef);

const catalogue = { branches: [], today: '2026-12-28' };
const TEAM = {
  roles: { roles: [], label: () => '', tone: () => 'stone' },
  branches: [],
  multiBranch: false,
} as unknown as Pick<
  Parameters<typeof useTeamTable>[0],
  'roles' | 'branches' | 'multiBranch'
>;
const quiet = { sort: undefined, onSortChange: () => undefined };

/** Every exported table's date columns: how it is made, the column, its row, and the file's text. */
const COLUMNS: [string, () => unknown, string, object, string | null][] = [
  [
    'Patients › Follow-up',
    () => usePatientsTable({ rows: [], ...quiet, contactActions: () => ({}) }),
    'followUp',
    { followUpAt: INSTANT },
    MOMENT,
  ],
  [
    'Patients › Follow-up, without one',
    () => usePatientsTable({ rows: [], ...quiet, contactActions: () => ({}) }),
    'followUp',
    { followUpAt: null },
    null,
  ],
  [
    'Offerings › Updated',
    () => useOfferingsTable({ rows: [], ...quiet, catalogue }),
    'updated',
    { updatedAt: INSTANT },
    MOMENT,
  ],
  [
    'Offers › Updated',
    () => useOffersTable({ rows: [], catalogue, nameOf: () => undefined }),
    'updated',
    { updatedAt: INSTANT },
    MOMENT,
  ],
  [
    'Offers › Valid',
    () => useOffersTable({ rows: [], catalogue, nameOf: () => undefined }),
    'valid',
    { startsOn: '2026-12-01', endsOn: DAY },
    `2026-12-01 – ${DAY}`,
  ],
  [
    'Users › Updated',
    () => useTeamTable({ rows: [], ...quiet, ...TEAM }),
    'updatedAt',
    { updatedAt: INSTANT },
    MOMENT,
  ],
  ['Sales › When', () => useSaleColumns(), 'when', { soldAt: INSTANT }, MOMENT],
  ['Purchase orders › Date', () => usePurchaseOrderColumns(), 'date', { date: DAY }, DAY],
  ['MRs › Last visit', () => useMrColumns(), 'lastVisit', { lastVisitOn: DAY }, DAY],
  ['MRs › Next visit', () => useMrColumns(), 'nextVisit', { nextVisitOn: null }, null],
  [
    'Supplier credits › Since',
    () => useSupplierCreditColumns(),
    'since',
    { createdAt: INSTANT },
    MOMENT,
  ],
  [
    'Customer credits › Since',
    () => useCustomerCreditColumns(),
    'since',
    { createdAt: INSTANT },
    MOMENT,
  ],
  [
    'Ledger › When',
    () => useLedgerTable([], 'ledger'),
    'when',
    { paidAt: INSTANT },
    MOMENT,
  ],
  ['Stock purchases › Date', () => useStockPurchaseColumns(), 'date', { date: DAY }, DAY],
  [
    'Stock movements › When',
    () => useStockMovementColumns({ onOpenPurchase: () => undefined }),
    'when',
    { createdAt: INSTANT },
    MOMENT,
  ],
  [
    'A patient’s visits › When',
    () => useVisitsTable([]),
    'when',
    { date: DAY, startTime: '18:30' },
    MOMENT,
  ],
  [
    'A patient’s prescriptions › Date',
    () => usePrescriptionsTable([]),
    'date',
    { date: DAY },
    DAY,
  ],
  [
    'A patient’s prescriptions › Updated',
    () => usePrescriptionsTable([]),
    'updated',
    { updatedAt: INSTANT },
    MOMENT,
  ],
  [
    'A patient’s treatments › Date',
    () => useTreatmentsTable([]),
    'date',
    { performedAt: INSTANT },
    MOMENT,
  ],
  ['A patient’s reports › Date', () => useReportsTable([]), 'date', { date: DAY }, DAY],
  ['A patient’s invoices › Date', () => useInvoicesTable([]), 'date', { date: DAY }, DAY],
  [
    'A patient’s payments › When',
    () => usePatientPaymentsTable([]),
    'when',
    { paidAt: INSTANT },
    MOMENT,
  ],
];

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}
  >
    {children}
  </QueryClientProvider>
);

/*
 * Bug 42: a file is opened another day and elsewhere, so "Tomorrow 6:30 PM" says the wrong day.
 * The viewer here is a day early, in New York, reading Arabic digits.
 */
describe('a date in an exported file', () => {
  const locale = useLocaleStore.getState();
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T13:00:00Z') });
    useLocaleStore.setState({ timeZone: 'America/New_York', formatLocale: 'ar-EG' });
  });
  afterEach(() => {
    vi.useRealTimers();
    useLocaleStore.setState(locale);
  });

  it.each(COLUMNS)('%s: the clinic’s own day and time', (_name, make, id, row, text) => {
    const { result } = renderHook(make, { wrapper });
    const column = columnsOf(result.current).find((candidate) => candidate.id === id);
    expect(column?.meta?.exportValue?.(row)).toBe(text);
  });
});
