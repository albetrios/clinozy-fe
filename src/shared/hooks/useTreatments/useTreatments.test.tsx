import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as OfferingsApiModule from '@/shared/api/app/offerings-api.ts';
import { fetchAllOfferings } from '@/shared/api/app/offerings-api.ts';
import type * as PackagesApiModule from '@/shared/api/app/patient-packages-api.ts';
import {
  listPatientBoughtOfferings,
  patientPackageQueryKeys,
} from '@/shared/api/app/patient-packages-api.ts';
import type { PatientPurchaseRow } from '@/shared/api/app/patient-packages-contracts.ts';
import type * as TreatmentsApiModule from '@/shared/api/app/treatments-api.ts';
import {
  createTreatment,
  listPatientTreatments,
  listTreatmentCheckIns,
  reverseTreatment,
  updateTreatment,
} from '@/shared/api/app/treatments-api.ts';
import type {
  TreatmentFields,
  TreatmentRecord,
} from '@/shared/api/app/treatments-contracts.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { offeringRecord } from '@/tests/utils/offering-doubles.ts';

import {
  useCreateNextTreatment,
  useCreateTreatment,
  usePatientTreatments,
  useReverseTreatment,
  useTreatmentFeedback,
  useUpdateTreatment,
} from './useTreatments.ts';

vi.mock('@/shared/api/app/treatments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof TreatmentsApiModule>()),
  listPatientTreatments: vi.fn(),
  listTreatmentCheckIns: vi.fn(),
  createTreatment: vi.fn(),
  updateTreatment: vi.fn(),
  reverseTreatment: vi.fn(),
}));

vi.mock('@/shared/api/app/patient-packages-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof PackagesApiModule>()),
  listPatientBoughtOfferings: vi.fn(),
}));
vi.mock('@/shared/api/app/offerings-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof OfferingsApiModule>()),
  fetchAllOfferings: vi.fn(),
}));

const PATIENT_ID = 'pat_priya0000000000000000';

/** A done session on no package. */
function treatmentRecord(overrides: Partial<TreatmentRecord> = {}): TreatmentRecord {
  return {
    id: 'trt_lhr00000000000000000',
    patientId: PATIENT_ID,
    appointmentId: null,
    offeringId: null,
    name: 'LHR Full Face',
    template: 'skin',
    performedAt: '2026-10-10T01:41:02.988Z',
    doctorId: null,
    therapistId: null,
    bodyParts: ['face'],
    sessionNumber: 1,
    parameters: {},
    remark: null,
    aftercareCall: 'next_day',
    packageId: null,
    isBilled: null,
    status: 'done',
    reversedReason: null,
    reversedAt: null,
    latestCheckIn: null,
    createdAt: '2026-10-10T01:41:02.988Z',
    updatedAt: '2026-10-10T01:41:02.988Z',
    ...overrides,
  };
}

const FIELDS: TreatmentFields = {
  name: 'Back Peeling',
  template: 'skin',
  offeringId: null,
  doctorId: null,
  therapistId: null,
  bodyParts: ['back'],
  sessionNumber: 1,
  parameters: { type: 'Peel' },
  remark: null,
  aftercareCall: 'next_day',
};

/** The server the mocked api serves. */
let stored: TreatmentRecord[] = [];
let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  signInTestMember();
  stored = [treatmentRecord()];
  vi.mocked(listPatientTreatments).mockImplementation(async () => [...stored]);
  vi.mocked(listTreatmentCheckIns).mockResolvedValue([
    { id: 'chk_one00000000000000000', date: '2026-10-11', feel: 'better', score: 7 },
  ]);
  vi.mocked(createTreatment).mockImplementation(async ({ input }) => {
    const saved = treatmentRecord({
      ...input,
      id: 'trt_new00000000000000000',
      packageId: input.packageId,
    });
    stored = [saved, ...stored];
    return saved;
  });
  vi.mocked(updateTreatment).mockImplementation(async ({ treatment, fields }) => {
    const saved = { ...treatment, ...fields, updatedAt: '2026-10-10T03:00:00.000Z' };
    stored = stored.map((row) => (row.id === saved.id ? saved : row));
    return saved;
  });
  vi.mocked(reverseTreatment).mockImplementation(async ({ treatment, reason }) => {
    const saved: TreatmentRecord = {
      ...treatment,
      status: 'reversed',
      reversedReason: reason,
      packageId: null,
    };
    stored = stored.map((row) => (row.id === saved.id ? saved : row));
    return saved;
  });
});
afterEach(() => {
  client.clear();
  useOrganizationStore.getState().clearOrganization();
});

describe('usePatientTreatments', () => {
  it('reads a patient’s sessions', async () => {
    const { result } = renderHook(() => usePatientTreatments(PATIENT_ID), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(listPatientTreatments).toHaveBeenCalledWith(PATIENT_ID);
  });

  it('stays idle without a patient, or while a caller holds it off', () => {
    const none = renderHook(() => usePatientTreatments(''), { wrapper });
    const held = renderHook(() => usePatientTreatments(PATIENT_ID, { enabled: false }), {
      wrapper,
    });
    expect(none.result.current.fetchStatus).toBe('idle');
    expect(held.result.current.fetchStatus).toBe('idle');
    expect(listPatientTreatments).not.toHaveBeenCalled();
  });

  it('reads again on each opening when asked, however fresh the copy (bug 159)', async () => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 5 * 60_000 } },
    });
    const first = renderHook(() => usePatientTreatments(PATIENT_ID), { wrapper });
    await waitFor(() => expect(first.result.current.data).toHaveLength(1));
    first.unmount();
    // The doctor records a peel on another computer.
    stored = [treatmentRecord({ id: 'trt_peel0000000000000000' }), ...stored];

    const plain = renderHook(() => usePatientTreatments(PATIENT_ID), { wrapper });
    expect(plain.result.current.data).toHaveLength(1);
    plain.unmount();
    expect(listPatientTreatments).toHaveBeenCalledTimes(1);

    const fresh = renderHook(
      () => usePatientTreatments(PATIENT_ID, { refetchOnMount: 'always' }),
      { wrapper },
    );
    // The cached sessions stay on screen while it reads — no blink.
    expect(fresh.result.current.data).toHaveLength(1);
    await waitFor(() => expect(fresh.result.current.data).toHaveLength(2));
  });

  it('polls while open when asked, keeping the sessions on screen (bug 159)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = renderHook(
        () => usePatientTreatments(PATIENT_ID, { refetchInterval: 60_000 }),
        { wrapper },
      );
      await waitFor(() => expect(result.current.data).toHaveLength(1));
      stored = [treatmentRecord({ id: 'trt_peel0000000000000000' }), ...stored];

      await act(() => vi.advanceTimersByTimeAsync(60_000));
      await waitFor(() => expect(result.current.data).toHaveLength(2));
      expect(result.current.isPending).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useTreatmentFeedback', () => {
  it('reads one session’s check-ins, and nothing without a session', async () => {
    const { result } = renderHook(
      () => ({
        open: useTreatmentFeedback(PATIENT_ID, 'trt_lhr00000000000000000'),
        none: useTreatmentFeedback(PATIENT_ID, null),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.open.data).toHaveLength(1));
    expect(listTreatmentCheckIns).toHaveBeenCalledTimes(1);
    expect(listTreatmentCheckIns).toHaveBeenCalledWith(
      PATIENT_ID,
      'trt_lhr00000000000000000',
    );
    expect(result.current.none.fetchStatus).toBe('idle');
  });
});

describe('the treatment writes', () => {
  function renderWrites() {
    return renderHook(
      () => ({
        list: usePatientTreatments(PATIENT_ID),
        create: useCreateTreatment(),
        update: useUpdateTreatment(),
        reverse: useReverseTreatment(),
      }),
      { wrapper },
    );
  }

  it('records a session with the action’s key and refreshes the list', async () => {
    const { result } = renderWrites();
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));
    await act(() =>
      result.current.create.mutateAsync({
        patientId: PATIENT_ID,
        input: { ...FIELDS, packageId: 'poff_lhr0000000000000000' },
      }),
    );
    expect(createTreatment).toHaveBeenCalledWith({
      patientId: PATIENT_ID,
      input: { ...FIELDS, packageId: 'poff_lhr0000000000000000' },
      idempotencyKey: expect.any(String),
    });
    await waitFor(() => expect(result.current.list.data).toHaveLength(2));
  });

  it('saves a change and reverses a session, each refreshing the list', async () => {
    const { result } = renderWrites();
    await waitFor(() => expect(result.current.list.data).toHaveLength(1));
    const [session] = stored;
    if (!session) throw new Error('no session');
    await act(() =>
      result.current.update.mutateAsync({
        treatment: session,
        fields: { ...FIELDS, remark: 'Settled' },
      }),
    );
    expect(updateTreatment).toHaveBeenCalledWith({
      treatment: session,
      fields: { ...FIELDS, remark: 'Settled' },
      idempotencyKey: expect.any(String),
    });
    await waitFor(() => expect(result.current.list.data?.[0]?.remark).toBe('Settled'));

    await act(() =>
      result.current.reverse.mutateAsync({
        treatment: stored[0] ?? session,
        reason: 'Wrong patient',
      }),
    );
    expect(reverseTreatment).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: 'Wrong patient',
        idempotencyKey: expect.any(String),
      }),
    );
    await waitFor(() =>
      expect(result.current.list.data?.[0]).toMatchObject({
        status: 'reversed',
        reversedReason: 'Wrong patient',
      }),
    );
  });
});

describe('useCreateNextTreatment — Repeat and Copy (bugs 2 and 5)', () => {
  const PEEL = offeringRecord({ id: 'off_peel', name: 'Chemical peel', isActive: true });
  const paid = (overrides: Partial<PatientPurchaseRow> = {}): PatientPurchaseRow => ({
    id: 'poff_paid',
    offeringId: PEEL.id,
    name: PEEL.name,
    sessionsTotal: 1,
    sessionsUsed: 0,
    sessionsLeft: 1,
    status: 'active',
    validUntil: null,
    invoiceId: null,
    createdAt: '2026-10-10T01:00:00.000Z',
    updatedAt: '2026-10-10T01:00:00.000Z',
    isPackage: false,
    ...overrides,
  });
  const record = async (after: Partial<TreatmentRecord>) => {
    const { result } = renderHook(() => useCreateNextTreatment(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({
          patientId: PATIENT_ID,
          after: treatmentRecord(after),
          input: FIELDS,
        })
        .catch(() => undefined);
    });
    return vi.mocked(createTreatment).mock.calls[0]?.[0].input;
  };

  beforeEach(() => {
    vi.mocked(fetchAllOfferings).mockResolvedValue([PEEL]);
    vi.mocked(listPatientBoughtOfferings).mockResolvedValue([paid()]);
  });

  it('spends a treatment bought at another desk since the screen was read', async () => {
    client.setDefaultOptions({ queries: { retry: false, staleTime: 300_000 } });
    client.setQueryData(patientPackageQueryKeys.bought('org_test', PATIENT_ID), []);
    expect(await record({ offeringId: PEEL.id })).toMatchObject({
      offeringId: PEEL.id,
      packageId: 'poff_paid',
    });
  });

  it('links a session saved by name alone when the price list has that name', async () => {
    expect(await record({ name: 'chemical  PEEL' })).toMatchObject({
      offeringId: PEEL.id,
      packageId: 'poff_paid',
    });
  });

  it('records it on its own, billable, when nothing bought pays for it', async () => {
    vi.mocked(listPatientBoughtOfferings).mockResolvedValue([
      paid({ status: 'used_up', sessionsLeft: 0 }),
      paid({ id: 'poff_other', offeringId: 'off_other' }),
    ]);
    expect(await record({ offeringId: PEEL.id, packageId: 'poff_paid' })).toMatchObject({
      offeringId: PEEL.id,
      packageId: null,
    });
  });

  it('keeps the name alone of one the clinic no longer sells, unless a purchase pays it', async () => {
    vi.mocked(fetchAllOfferings).mockResolvedValue([{ ...PEEL, isActive: false }]);
    expect(await record({ offeringId: PEEL.id })).toMatchObject({
      offeringId: PEEL.id,
      packageId: 'poff_paid',
    });
    vi.mocked(createTreatment).mockClear();
    vi.mocked(listPatientBoughtOfferings).mockResolvedValue([]);
    expect(await record({ offeringId: PEEL.id })).toMatchObject({
      offeringId: null,
      packageId: null,
    });
  });

  it('still records it when only the price list cannot be read', async () => {
    vi.mocked(fetchAllOfferings).mockRejectedValue(new TypeError('down'));
    vi.mocked(listPatientBoughtOfferings).mockResolvedValue([]);
    expect(await record({ offeringId: PEEL.id })).toMatchObject({
      offeringId: PEEL.id,
      packageId: null,
    });
  });

  it('numbers it after the patient’s sessions as the server has them now (bug 24)', async () => {
    vi.mocked(listPatientBoughtOfferings).mockResolvedValue([]);
    stored = [3, 1, 2].map((sessionNumber) =>
      treatmentRecord({ offeringId: PEEL.id, sessionNumber }),
    );
    expect(await record({ offeringId: PEEL.id, sessionNumber: 1 })).toMatchObject({
      packageId: null,
      sessionNumber: 4,
    });
  });

  it('records nothing when the sessions cannot be read', async () => {
    vi.mocked(listPatientTreatments).mockRejectedValue(new TypeError('down'));
    await record({ offeringId: PEEL.id });
    expect(createTreatment).not.toHaveBeenCalled();
  });

  it('records nothing when the purchases cannot be read', async () => {
    vi.mocked(listPatientBoughtOfferings).mockRejectedValue(new TypeError('down'));
    await record({ offeringId: PEEL.id });
    expect(createTreatment).not.toHaveBeenCalled();
  });
});
