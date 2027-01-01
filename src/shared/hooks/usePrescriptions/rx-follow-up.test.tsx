import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appointmentQueryKeys } from '@/shared/api/app/appointments-api.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { appointmentRow } from '@/tests/utils/appointment-doubles.ts';
import { TEST_CONTACT_ID } from '@/tests/utils/patient-doubles.ts';

import {
  RX_FOLLOW_UP_WAIT_MS,
  type RxFollowUpFile,
  rxFollowUpPrefill,
  useLoadRxFollowUp,
  useRxFollowUpSource,
} from './rx-follow-up.ts';

const { appointmentsApi, accessDouble } = vi.hoisted(() => ({
  appointmentsApi: { fetchPersonAppointments: vi.fn() },
  accessDouble: { codes: new Set<string>(), isResolved: true },
}));
vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...appointmentsApi,
}));
vi.mock('@/shared/hooks/useAppAccess/index.ts', () => ({
  useAppAccess: () => ({
    isResolved: accessDouble.isResolved,
    canCode: (code: string) => accessDouble.codes.has(code),
  }),
}));

/*
 * Bug 190 (review M2, m2): a prescription's follow-up is the first booked visit strictly after
 * its own day — a visit booked for that same day never hides the real next one — else the file's
 * follow-up date; the bookings are read fresh when the screen opens, and never without
 * `appointment:read`.
 */

const RX_DAY = '2027-01-01';
/** 11 Jan, 10:00 at the clinic — the file's follow-up as the API keeps it. */
const FILE_FOLLOW_UP = '2027-01-11T04:30:00.000Z';

const visit = (
  date: string,
  status:
    'scheduled' | 'confirmed' | 'cancelled' | 'completed' | 'checked_in' = 'scheduled',
) => appointmentRow({ date, status, contactId: TEST_CONTACT_ID });

describe('rxFollowUpPrefill — the rule', () => {
  it('takes the first booked visit strictly after the prescription’s day: a same-day booking hides nothing', () => {
    expect(
      rxFollowUpPrefill({
        visits: [visit('2027-01-20'), visit(RX_DAY), visit('2027-01-11', 'confirmed')],
        followUpAt: null,
        after: RX_DAY,
      }),
    ).toBe('2027-01-11');
  });

  it('skips a cancelled, completed or checked-in visit', () => {
    expect(
      rxFollowUpPrefill({
        visits: [
          visit('2027-01-05', 'cancelled'),
          visit('2027-01-06', 'completed'),
          visit('2027-01-07', 'checked_in'),
          visit('2027-01-09'),
        ],
        followUpAt: null,
        after: RX_DAY,
      }),
    ).toBe('2027-01-09');
  });

  it('else the file’s follow-up, on the clinic’s calendar, when it is after the day', () => {
    expect(
      rxFollowUpPrefill({ visits: [], followUpAt: FILE_FOLLOW_UP, after: RX_DAY }),
    ).toBe('2027-01-11');
    // Late evening at the clinic is still that day there, not the next UTC one.
    expect(
      rxFollowUpPrefill({
        visits: [],
        followUpAt: '2027-01-10T18:00:00.000Z',
        after: RX_DAY,
      }),
    ).toBe('2027-01-10');
    expect(
      rxFollowUpPrefill({ visits: [], followUpAt: FILE_FOLLOW_UP, after: '2027-01-11' }),
    ).toBeNull();
  });

  it('else none — nothing booked after the day and no date on the file', () => {
    expect(
      rxFollowUpPrefill({ visits: [visit(RX_DAY)], followUpAt: null, after: RX_DAY }),
    ).toBeNull();
  });
});

describe('useRxFollowUpSource — where the follow-up comes from', () => {
  let client: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const file = (followUpAt: string | null = null): RxFollowUpFile => ({
    patient: { contactId: TEST_CONTACT_ID, followUpAt },
  });
  const render = (current: RxFollowUpFile | undefined = file()) =>
    renderHook(({ at }) => useRxFollowUpSource({ file: at }), {
      wrapper,
      initialProps: { at: current },
    });

  beforeEach(() => {
    signInTestMember();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    appointmentsApi.fetchPersonAppointments.mockReset();
    accessDouble.codes = new Set(['appointment:read']);
    accessDouble.isResolved = true;
  });
  afterEach(() => client.clear());

  it('reads the Visits tab’s bookings and picks the next one after the day', async () => {
    appointmentsApi.fetchPersonAppointments.mockResolvedValue([
      visit(RX_DAY),
      visit('2027-01-11'),
    ]);
    const { result } = render();
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(appointmentsApi.fetchPersonAppointments).toHaveBeenCalledWith(TEST_CONTACT_ID);
    expect(result.current.pick(RX_DAY)).toBe('2027-01-11');
    expect(result.current.pick('2027-01-11')).toBeNull();
  });

  it('is not ready on a cached copy: it reads the bookings again when the screen opens (m2)', async () => {
    // A colleague cancelled the 11 Jan visit after this copy was read.
    client.setQueryData(appointmentQueryKeys.person('org_test', TEST_CONTACT_ID), [
      visit('2027-01-11'),
    ]);
    const answer = Promise.withResolvers<ReturnType<typeof visit>[]>();
    appointmentsApi.fetchPersonAppointments.mockReturnValue(answer.promise);
    const { result } = render();
    expect(result.current.ready).toBe(false);
    answer.resolve([visit('2027-01-11', 'cancelled')]);
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.pick(RX_DAY)).toBeNull();
  });

  it('without appointment:read it never asks for the bookings: the file’s date alone', async () => {
    accessDouble.codes = new Set();
    const { result } = render(file(FILE_FOLLOW_UP));
    expect(result.current.ready).toBe(true);
    expect(result.current.pick(RX_DAY)).toBe('2027-01-11');
    expect(appointmentsApi.fetchPersonAppointments).not.toHaveBeenCalled();
  });

  it('waits for the file and for the member’s access', () => {
    expect(render(undefined).result.current.ready).toBe(false);
    accessDouble.isResolved = false;
    expect(render().result.current.ready).toBe(false);
  });

  it('a failed read of the bookings falls back to the file’s date', async () => {
    appointmentsApi.fetchPersonAppointments.mockRejectedValue(new Error('down'));
    const { result } = render(file(FILE_FOLLOW_UP));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.pick(RX_DAY)).toBe('2027-01-11');
  });
});

describe('useLoadRxFollowUp — the follow-up for a write made on one tap (Copy, the visit flow)', () => {
  let client: QueryClient;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const file = (followUpAt: string | null = null): RxFollowUpFile => ({
    patient: { contactId: TEST_CONTACT_ID, followUpAt },
  });
  const renderLoad = () => renderHook(() => useLoadRxFollowUp(), { wrapper });

  beforeEach(() => {
    signInTestMember();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    appointmentsApi.fetchPersonAppointments.mockReset();
    accessDouble.codes = new Set(['appointment:read']);
    accessDouble.isResolved = true;
  });
  afterEach(() => client.clear());

  it('reads nothing until asked, then asks the server now — a cached copy is not trusted', async () => {
    client.setQueryData(appointmentQueryKeys.person('org_test', TEST_CONTACT_ID), [
      visit('2027-01-11'),
    ]);
    appointmentsApi.fetchPersonAppointments.mockResolvedValue([
      visit(RX_DAY),
      visit('2027-01-11', 'cancelled'),
      visit('2027-01-14'),
    ]);
    const { result } = renderLoad();
    expect(appointmentsApi.fetchPersonAppointments).not.toHaveBeenCalled();
    expect(await result.current({ after: RX_DAY, file: file(FILE_FOLLOW_UP) })).toBe(
      '2027-01-14',
    );
    expect(appointmentsApi.fetchPersonAppointments).toHaveBeenCalledWith(TEST_CONTACT_ID);
  });

  it('falls back to the file’s date when the read fails, and none without a file', async () => {
    appointmentsApi.fetchPersonAppointments.mockRejectedValue(new Error('down'));
    const { result } = renderLoad();
    expect(await result.current({ after: RX_DAY, file: file(FILE_FOLLOW_UP) })).toBe(
      '2027-01-11',
    );
    expect(await result.current({ after: RX_DAY, file: undefined })).toBeNull();
  });

  it('waits at most four seconds for a read that never answers: the file’s date, the late answer ignored (m4)', async () => {
    vi.useFakeTimers();
    try {
      const answer = Promise.withResolvers<ReturnType<typeof visit>[]>();
      appointmentsApi.fetchPersonAppointments.mockReturnValue(answer.promise);
      const { result } = renderLoad();
      let followUp: string | null | undefined;
      void result.current({ after: RX_DAY, file: file(FILE_FOLLOW_UP) }).then((date) => {
        followUp = date;
      });
      await vi.advanceTimersByTimeAsync(RX_FOLLOW_UP_WAIT_MS - 1);
      expect(followUp).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(followUp).toBe('2027-01-11');
      answer.resolve([visit('2027-01-05')]);
      await vi.advanceTimersByTimeAsync(0);
      expect(followUp).toBe('2027-01-11');
    } finally {
      vi.useRealTimers();
    }
  });

  it('never asks for the bookings without appointment:read', async () => {
    accessDouble.codes = new Set();
    const { result } = renderLoad();
    expect(await result.current({ after: RX_DAY, file: file(FILE_FOLLOW_UP) })).toBe(
      '2027-01-11',
    );
    expect(appointmentsApi.fetchPersonAppointments).not.toHaveBeenCalled();
  });
});
