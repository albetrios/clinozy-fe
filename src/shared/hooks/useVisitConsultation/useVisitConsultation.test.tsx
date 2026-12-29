import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/api/app/invoices-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllInvoices: vi.fn(),
}));
vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAppointment: vi.fn(),
  fetchPersonAppointments: vi.fn(),
}));
vi.mock('@/shared/api/app/offerings-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllOfferings: vi.fn(),
}));

import {
  fetchAppointment,
  fetchPersonAppointments,
} from '@/shared/api/app/appointments-api.ts';
import type { AppointmentRecord } from '@/shared/api/app/appointments-contracts.ts';
import { fetchAllInvoices, invoiceQueryKeys } from '@/shared/api/app/invoices-api.ts';
import { fetchAllOfferings } from '@/shared/api/app/offerings-api.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { appointmentRow } from '@/tests/utils/appointment-doubles.ts';
import {
  INVOICE_TEST_OFFERINGS,
  TEST_CONSULTATION_ID,
} from '@/tests/utils/invoice-doubles.ts';
import { invoiceRecord } from '@/tests/utils/payments-doubles.ts';

import { readVisitConsultation, useVisitConsultation } from './useVisitConsultation.ts';

const VISIT = appointmentRow({
  date: '2026-10-10',
  createdAt: '2026-10-08T08:00:00.000Z',
  status: 'checked_in',
  checkedInAt: '2026-10-10T04:00:00.000Z',
});
/** The day's consultation invoice #5. */
const BILL = invoiceRecord();

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
const render = (booking: AppointmentRecord | null, enabled = true) =>
  renderHook(() => useVisitConsultation(booking, { enabled }), { wrapper });

beforeEach(() => {
  signInTestMember();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(fetchAppointment).mockReset().mockResolvedValue(VISIT);
  vi.mocked(fetchPersonAppointments).mockReset().mockResolvedValue([VISIT]);
  vi.mocked(fetchAllInvoices).mockReset().mockResolvedValue([]);
  vi.mocked(fetchAllOfferings).mockReset().mockResolvedValue(INVOICE_TEST_OFFERINGS);
});
afterEach(() => {
  onlineManager.setOnline(true);
  client.clear();
});

describe('useVisitConsultation', () => {
  it('has the fee ready, reading the person’s invoices up to the visit', async () => {
    const { result } = render(VISIT);
    expect(result.current).toMatchObject({ data: undefined, isPending: true });
    await waitFor(() => expect(result.current.data?.state).toBe('ready'));
    expect(result.current).toMatchObject({ isPending: false, isError: false });
    expect(result.current.data?.offering?.id).toBe(TEST_CONSULTATION_ID);
    expect(fetchAllInvoices).toHaveBeenCalledWith({
      contactId: VISIT.contactId,
      dayTo: '2026-10-10',
    });
  });

  it('follows an invoice write: its fee is billed', async () => {
    const { result } = render(VISIT);
    await waitFor(() => expect(result.current.data?.state).toBe('ready'));
    vi.mocked(fetchAllInvoices).mockResolvedValue([BILL]);
    await act(() => client.invalidateQueries({ queryKey: invoiceQueryKeys.all }));
    await waitFor(() =>
      expect(result.current.data).toMatchObject({ state: 'billed', invoices: [BILL] }),
    );
  });

  it('has nothing for a follow-up straight away, reading nothing — a retry neither', async () => {
    const { result } = render({ ...VISIT, type: 'follow_up' });
    expect(result.current).toMatchObject({ data: { state: 'none' }, isPending: false });
    await act(() => result.current.refetch());
    expect(fetchAllInvoices).not.toHaveBeenCalled();
    expect(fetchAllOfferings).not.toHaveBeenCalled();
    expect(fetchPersonAppointments).not.toHaveBeenCalled();
  });

  it('waits for its booking, and stays idle while off', () => {
    expect(render(null).result.current).toMatchObject({
      data: undefined,
      isPending: true,
    });
    expect(render(VISIT, false).result.current).toMatchObject({
      data: undefined,
      isPending: false,
      isError: false,
    });
    expect(fetchAllInvoices).not.toHaveBeenCalled();
  });

  it('says a read failed only while it has nothing to show, and reads again on Retry', async () => {
    vi.mocked(fetchAllInvoices).mockRejectedValueOnce(new Error('down'));
    const { result } = render(VISIT);
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current).toMatchObject({ data: undefined, isPending: false });
    await act(() => result.current.refetch());
    await waitFor(() => expect(result.current.data?.state).toBe('ready'));
    expect(result.current.isError).toBe(false);

    vi.mocked(fetchAllInvoices).mockRejectedValueOnce(new Error('down'));
    await act(() => result.current.refetch());
    expect(result.current).toMatchObject({ isError: false, data: { state: 'ready' } });
  });
});

describe('readVisitConsultation', () => {
  const read = () =>
    readVisitConsultation(client, {
      organizationId: 'org_test',
      appointmentId: VISIT.id,
    });

  it('asks the server past a fresh cached copy', async () => {
    expect((await read()).state).toBe('ready');
    vi.mocked(fetchAllInvoices).mockResolvedValue([BILL]);
    expect((await read()).state).toBe('billed');
  });

  it('reads the booking alone when it is no consultation', async () => {
    vi.mocked(fetchAppointment).mockResolvedValue({ ...VISIT, type: 'treatment' });
    expect((await read()).state).toBe('none');
    expect(fetchAllInvoices).not.toHaveBeenCalled();
  });

  it('fails at once offline instead of waiting for the connection', async () => {
    onlineManager.setOnline(false);
    vi.mocked(fetchAppointment).mockRejectedValue(new Error('offline'));
    await expect(read()).rejects.toThrow('offline');
  });
});
