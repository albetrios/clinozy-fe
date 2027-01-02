import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PatientFile } from '@/shared/api/app/patient-file-contracts.ts';
import type { PrescriptionRecord } from '@/shared/api/app/prescriptions-contracts.ts';
import { RX_FOLLOW_UP_WAIT_MS } from '@/shared/hooks/usePrescriptions/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { appointmentRow } from '@/tests/utils/appointment-doubles.ts';
import {
  patientFile,
  patientRecord,
  TEST_CONTACT_ID,
} from '@/tests/utils/patient-doubles.ts';

import { prescriptionRecord } from '../../__tests__/integration/prescription-doubles.ts';
import { newRxForm, rxFieldsOf, rxFormOf, type RxFormValues } from './rx-form.ts';
import { useRxFollowUpPrefill } from './use-rx-follow-up.ts';

const { appointmentsApi, accessDouble } = vi.hoisted(() => ({
  appointmentsApi: { fetchPersonAppointments: vi.fn() },
  accessDouble: { codes: new Set<string>() },
}));
vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...appointmentsApi,
}));
vi.mock('@/shared/hooks/useAppAccess/index.ts', () => ({
  useAppAccess: () => ({
    isResolved: true,
    canCode: (code: string) => accessDouble.codes.has(code),
  }),
}));

/*
 * Bug 190: the drawer's follow-up date comes from the patient's next booked visit after the
 * prescription's day, else the file's follow-up date, else none — filled from a fresh read, kept
 * in step while the member has not touched it, and never left before the prescription's day.
 */

const TODAY = '2027-01-01';
/** 11 Jan, 10:00 at the clinic — the file's follow-up as the API keeps it. */
const FILE_FOLLOW_UP = '2027-01-11T04:30:00.000Z';

const booked = (date: string, status: 'scheduled' | 'cancelled' = 'scheduled') =>
  appointmentRow({ date, status, contactId: TEST_CONTACT_ID });

const fileWith = (followUpAt: string | null = null) =>
  patientFile({ patient: patientRecord({ followUpAt }) });

function renderPrefill({
  file = fileWith(),
  start = newRxForm(TODAY, 'dr'),
  prescription = null,
  writable = true,
}: {
  file?: PatientFile | undefined;
  start?: RxFormValues;
  prescription?: PrescriptionRecord | null;
  writable?: boolean;
} = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    ({ current }: { current: PatientFile | undefined }) => {
      const form = useForm<RxFormValues>({ defaultValues: start });
      prefill.current = useRxFollowUpPrefill({
        form,
        file: current,
        prescription,
        writable,
      });
      return form;
    },
    { initialProps: { current: file }, wrapper },
  );
}

/** The hook's latest answer, for the save's wait. */
const prefill: { current?: ReturnType<typeof useRxFollowUpPrefill> } = {};

type Form = ReturnType<typeof renderPrefill>['result']['current'];
const followUpOf = (form: Form) => form.getValues().followUpDate;
const moveRxDay = (form: Form, date: string) =>
  act(() => form.setValue('date', date, { shouldDirty: true }));
const pickFollowUp = (form: Form, date: string | null) =>
  act(() =>
    form.setValue('followUpDate', date, { shouldDirty: true, shouldTouch: true }),
  );

describe('useRxFollowUpPrefill (bug 190)', () => {
  beforeEach(() => {
    signInTestMember();
    accessDouble.codes = new Set(['appointment:read']);
    appointmentsApi.fetchPersonAppointments.mockReset();
    appointmentsApi.fetchPersonAppointments.mockResolvedValue([]);
  });

  it('fills a new prescription with the next visit after its day — a same-day booking hides nothing (M2)', async () => {
    appointmentsApi.fetchPersonAppointments.mockResolvedValue([
      booked(TODAY),
      booked('2027-01-11'),
    ]);
    const { result } = renderPrefill({ file: fileWith(FILE_FOLLOW_UP) });
    await waitFor(() => expect(followUpOf(result.current)).toBe('2027-01-11'));
    // Filled, not typed: closing it untouched asks nothing.
    expect(result.current.formState.isDirty).toBe(false);
    expect(rxFieldsOf(result.current.getValues()).followUpDate).toBe('2027-01-11');
  });

  it('else with the file’s follow-up date; else leaves it empty', async () => {
    const withDate = renderPrefill({ file: fileWith(FILE_FOLLOW_UP) });
    await waitFor(() => expect(followUpOf(withDate.result.current)).toBe('2027-01-11'));
    const withNone = renderPrefill();
    await waitFor(() =>
      expect(appointmentsApi.fetchPersonAppointments).toHaveBeenCalledTimes(2),
    );
    await act(async () => {});
    expect(followUpOf(withNone.result.current)).toBeNull();
  });

  it('fills only from a fresh read: nothing while the bookings are read again (m2)', async () => {
    const answer = Promise.withResolvers<ReturnType<typeof booked>[]>();
    appointmentsApi.fetchPersonAppointments.mockReturnValue(answer.promise);
    const { result } = renderPrefill({ file: fileWith(FILE_FOLLOW_UP) });
    expect(followUpOf(result.current)).toBeNull();
    // The 11 Jan visit was cancelled by a colleague: the fresh read offers the 20th.
    await act(async () =>
      answer.resolve([booked('2027-01-11', 'cancelled'), booked('2027-01-20')]),
    );
    await waitFor(() => expect(followUpOf(result.current)).toBe('2027-01-20'));
  });

  it('fills again while untouched when newer data arrives, and stops once the member picks (m2)', async () => {
    const { result, rerender } = renderPrefill({ file: fileWith(FILE_FOLLOW_UP) });
    await waitFor(() => expect(followUpOf(result.current)).toBe('2027-01-11'));
    rerender({ current: fileWith('2027-01-25T04:30:00.000Z') });
    await waitFor(() => expect(followUpOf(result.current)).toBe('2027-01-25'));
    pickFollowUp(result.current, '2027-01-28');
    rerender({ current: fileWith('2027-02-05T04:30:00.000Z') });
    expect(followUpOf(result.current)).toBe('2027-01-28');
  });

  it('keeps a date the member set, or cleared, before the read came back', async () => {
    const answer = Promise.withResolvers<ReturnType<typeof booked>[]>();
    appointmentsApi.fetchPersonAppointments.mockReturnValue(answer.promise);
    const { result } = renderPrefill({ file: fileWith(FILE_FOLLOW_UP) });
    pickFollowUp(result.current, '2027-01-20');
    pickFollowUp(result.current, null);
    await act(async () => answer.resolve([booked('2027-01-11')]));
    await act(async () => {});
    expect(followUpOf(result.current)).toBeNull();
  });

  it('a prefilled, untouched date follows the prescription’s day when it moves past it (M1)', async () => {
    appointmentsApi.fetchPersonAppointments.mockResolvedValue([
      booked('2027-01-11'),
      booked('2027-01-20'),
    ]);
    const { result } = renderPrefill();
    await waitFor(() => expect(followUpOf(result.current)).toBe('2027-01-11'));
    moveRxDay(result.current, '2027-01-15');
    expect(followUpOf(result.current)).toBe('2027-01-20');
    expect(result.current.getFieldState('followUpDate').error).toBeUndefined();
    expect(result.current.getFieldState('followUpDate').isDirty).toBe(false);
    moveRxDay(result.current, '2027-01-20');
    expect(followUpOf(result.current)).toBeNull();
  });

  it('a date the member chose is never dropped: it is flagged while it is before the prescription’s day, the same day allowed (M1)', async () => {
    const { result } = renderPrefill();
    await waitFor(() =>
      expect(appointmentsApi.fetchPersonAppointments).toHaveBeenCalled(),
    );
    pickFollowUp(result.current, '2027-01-11');
    moveRxDay(result.current, '2027-01-15');
    expect(followUpOf(result.current)).toBe('2027-01-11');
    expect(result.current.getFieldState('followUpDate').error?.message).toBe(
      'The follow-up can’t be before the prescription date',
    );
    moveRxDay(result.current, '2027-01-11');
    expect(result.current.getFieldState('followUpDate').error).toBeUndefined();
    moveRxDay(result.current, '2027-01-05');
    expect(result.current.getFieldState('followUpDate').error).toBeUndefined();
  });

  it('flags nothing on a draft that opens with a same-day follow-up (M1)', async () => {
    const draft = prescriptionRecord({ date: TODAY, followUpDate: TODAY });
    const { result } = renderPrefill({ start: rxFormOf(draft), prescription: draft });
    await act(async () => {});
    await act(async () => {});
    expect(followUpOf(result.current)).toBe(TODAY);
    expect(result.current.getFieldState('followUpDate').error).toBeUndefined();
  });

  it('never flags an approved prescription, or a drawer that only reads (M1)', async () => {
    const approved = prescriptionRecord({
      date: '2027-01-15',
      status: 'approved',
      followUpDate: '2027-01-11',
    });
    const draft = prescriptionRecord({ date: '2027-01-15', followUpDate: '2027-01-11' });
    const views = [
      renderPrefill({ start: rxFormOf(approved), prescription: approved }),
      renderPrefill({ start: rxFormOf(draft), prescription: draft, writable: false }),
    ];
    await act(async () => {});
    await act(async () => {});
    expect(
      views.map((view) => view.result.current.getFieldState('followUpDate').error),
    ).toEqual([undefined, undefined]);
  });

  it('keeps what a draft holds — a draft saved without a follow-up stays without one, the form clean (m2)', async () => {
    appointmentsApi.fetchPersonAppointments.mockResolvedValue([booked('2027-01-11')]);
    const draft = prescriptionRecord({ date: TODAY, followUpDate: null });
    const { result } = renderPrefill({ start: rxFormOf(draft), prescription: draft });
    await waitFor(() =>
      expect(appointmentsApi.fetchPersonAppointments).toHaveBeenCalled(),
    );
    await act(async () => {});
    await act(async () => {});
    expect(followUpOf(result.current)).toBeNull();
    expect(result.current.formState.isDirty).toBe(false);
  });

  it('never touches a saved date, an approved prescription, or a drawer that only reads', async () => {
    appointmentsApi.fetchPersonAppointments.mockResolvedValue([booked('2027-01-11')]);
    const saved = prescriptionRecord({ date: TODAY, followUpDate: '2027-01-25' });
    const approved = prescriptionRecord({
      date: TODAY,
      status: 'approved',
      followUpDate: null,
    });
    const draft = prescriptionRecord({ date: TODAY, followUpDate: null });
    const views = [
      renderPrefill({ start: rxFormOf(saved), prescription: saved }),
      renderPrefill({ start: rxFormOf(approved), prescription: approved }),
      renderPrefill({ start: rxFormOf(draft), prescription: draft, writable: false }),
    ];
    await act(async () => {});
    await act(async () => {});
    expect(views.map((view) => followUpOf(view.result.current))).toEqual([
      '2027-01-25',
      null,
      null,
    ]);
  });

  it('a member who may not read appointments is never sent for them: the file’s date', async () => {
    accessDouble.codes = new Set();
    const { result } = renderPrefill({ file: fileWith(FILE_FOLLOW_UP) });
    await waitFor(() => expect(followUpOf(result.current)).toBe('2027-01-11'));
    expect(appointmentsApi.fetchPersonAppointments).not.toHaveBeenCalled();
  });

  describe('the save’s wait for the bookings (m3)', () => {
    /** The wait a save makes now, and whether it is over. */
    function waitNow() {
      const state = { over: false };
      void prefill.current?.awaitFollowUp().then(() => {
        state.over = true;
      });
      return state;
    }

    it('a new prescription’s save waits for a read still out, then holds the booked date', async () => {
      const answer = Promise.withResolvers<ReturnType<typeof booked>[]>();
      appointmentsApi.fetchPersonAppointments.mockReturnValue(answer.promise);
      const { result } = renderPrefill({ file: fileWith(FILE_FOLLOW_UP) });
      const wait = waitNow();
      await act(async () => {});
      expect(wait.over).toBe(false);
      await act(async () => answer.resolve([booked('2027-01-20')]));
      await waitFor(() => expect(wait.over).toBe(true));
      expect(followUpOf(result.current)).toBe('2027-01-20');
    });

    it('goes on after four seconds with what the form holds when the read never answers', async () => {
      vi.useFakeTimers();
      try {
        appointmentsApi.fetchPersonAppointments.mockReturnValue(new Promise(() => {}));
        const { result } = renderPrefill({ file: fileWith(FILE_FOLLOW_UP) });
        const wait = waitNow();
        await act(() => vi.advanceTimersByTimeAsync(RX_FOLLOW_UP_WAIT_MS - 1));
        expect(wait.over).toBe(false);
        await act(() => vi.advanceTimersByTimeAsync(1));
        expect(wait.over).toBe(true);
        expect(followUpOf(result.current)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('waits for nothing once the bookings are read, or on a draft', async () => {
      appointmentsApi.fetchPersonAppointments.mockReturnValue(new Promise(() => {}));
      const draft = prescriptionRecord({ date: TODAY, followUpDate: null });
      renderPrefill({ start: rxFormOf(draft), prescription: draft });
      const wait = waitNow();
      await act(async () => {});
      expect(wait.over).toBe(true);
    });
  });

  it('waits for the file', async () => {
    appointmentsApi.fetchPersonAppointments.mockResolvedValue([booked('2027-01-11')]);
    const { result, rerender } = renderPrefill({ file: undefined });
    expect(followUpOf(result.current)).toBeNull();
    rerender({ current: fileWith() });
    await waitFor(() => expect(followUpOf(result.current)).toBe('2027-01-11'));
  });
});
