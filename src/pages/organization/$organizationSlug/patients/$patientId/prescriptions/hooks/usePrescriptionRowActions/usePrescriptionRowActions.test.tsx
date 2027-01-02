import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addCivilDays, appToday } from '@/shared/api/app/app-time.ts';
import { fetchPersonAppointments } from '@/shared/api/app/appointments-api.ts';
import { fetchMedicine } from '@/shared/api/app/medicines-api.ts';
import { patientFileQueryKeys } from '@/shared/api/app/patient-file-api.ts';
import type { PrescriptionRecord } from '@/shared/api/app/prescriptions-contracts.ts';
import type * as AppAccessModule from '@/shared/hooks/useAppAccess/index.ts';
import { RX_FOLLOW_UP_WAIT_MS } from '@/shared/hooks/usePrescriptions/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { appointmentRow } from '@/tests/utils/appointment-doubles.ts';
import { fsi } from '@/tests/utils/bidi-marks.ts';
import {
  patientFile,
  patientRecord,
  TEST_CONTACT_ID,
} from '@/tests/utils/patient-doubles.ts';
import { shownLocation } from '@/tests/utils/shown-location.ts';

import {
  prescriptionRecord,
  resetRxWorld,
  rxServerApi,
  TEST_PRESCRIPTION_ID,
} from '../../__tests__/integration/prescription-doubles.ts';
import {
  prescriptionsUrl,
  renderPrescriptions,
  resetPrescriptionsMember,
} from '../../__tests__/integration/prescriptions-test-router.tsx';
import type { PrescriptionDrawerAccess } from '../../components/PrescriptionDrawer/index.ts';
import { usePrescriptionRowActions } from './usePrescriptionRowActions.tsx';

const { notifyMock, printMock } = vi.hoisted(() => ({
  notifyMock: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    undo: vi.fn(),
    dismiss: vi.fn(),
  },
  printMock: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));
vi.mock('@/shared/components/PrintTemplate/print-document.ts', () => ({
  printDocument: printMock,
  PRINTING_ATTRIBUTE: 'data-printing',
}));
/** The store's own read of one medicine (bug 97): found while the stand-in store holds it, else 404. */
vi.mock('@/shared/api/app/medicines-api.ts', async (importOriginal) => {
  const { rxWorld } = await import('../../__tests__/integration/prescription-doubles.ts');
  const { HttpError } = await import('@/shared/errors/HttpError.ts');
  return {
    ...(await importOriginal<object>()),
    fetchMedicine: vi.fn(async (id: string) => {
      const medicine = rxWorld.medicines.find((candidate) => candidate.id === id);
      if (medicine) return { id, name: medicine.name };
      throw new HttpError('Not found', 404, `/app/medicines/${id}`, 'GET', {
        error: { code: 'not_found', detail: 'Medicine not found' },
      });
    }),
  };
});
/** A store read stopped at the page cap (bug 97). */
const storeRead = vi.hoisted(() => ({ cutShort: false }));
vi.mock('@/shared/api/fetch-all-pages.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isListCutShort: () => storeRead.cutShort,
}));
vi.mock('@/shared/api/app/prescriptions-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...(await import('../../__tests__/integration/prescription-doubles.ts')).rxServerApi,
}));
/** The file the server holds: whose allergies a copy is checked against. */
const server = vi.hoisted(() => ({ allergies: [] as string[] | null, fails: false }));
vi.mock('@/shared/api/app/patient-file-api.ts', async (importOriginal) => {
  const { patientFile, patientRecord } = await import('@/tests/utils/patient-doubles.ts');
  return {
    ...(await importOriginal<object>()),
    fetchPatientFile: vi.fn(async () => {
      if (server.fails) throw new TypeError('Failed to fetch');
      return patientFile({ patient: patientRecord({ allergies: server.allergies }) });
    }),
  };
});
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => {
  const { DOCTOR_NISHA } = await import('@/tests/utils/appointment-doubles.ts');
  return {
    ...(await importOriginal<object>()),
    fetchTeamDirectory: vi.fn(async () => [DOCTOR_NISHA]),
  };
});
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(async () => 'mem_nisha0000000000000000'),
}));

/**
 * The person's bookings the server holds (bug 190): what a copy's follow-up is read from, asked
 * now — `pending` holds the answer back (a slow read), `fails` loses it; `denied` takes
 * `appointment:read` from the member.
 */
const bookings = vi.hoisted(() => ({
  rows: [] as unknown[],
  fails: false,
  pending: null as Promise<void> | null,
  denied: false,
}));
vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPersonAppointments: vi.fn(async () => {
    if (bookings.pending) await bookings.pending;
    if (bookings.fails) throw new TypeError('Failed to fetch');
    return bookings.rows;
  }),
}));
vi.mock('@/shared/hooks/useAppAccess/index.ts', async (importOriginal) => {
  const real = await importOriginal<typeof AppAccessModule>();
  return {
    ...real,
    useAppAccess: () => {
      const access = real.useAppAccess();
      return {
        ...access,
        canCode: (code: string) =>
          !(bookings.denied && code === 'appointment:read') && access.canCode(code),
      };
    },
  };
});

/** Each render's hook result, the latest last. */
const captured: ReturnType<typeof usePrescriptionRowActions>[] = [];
const latest = () => captured.at(-1);
const onDelete = vi.fn();

function Probe(access: PrescriptionDrawerAccess) {
  captured.push(usePrescriptionRowActions({ ...access, onDelete }));
  return null;
}

const DRAFT = prescriptionRecord();
const APPROVED = prescriptionRecord({ status: 'approved' });
const EVERYTHING: PrescriptionDrawerAccess = {
  writes: true,
  approves: true,
  deletes: true,
  editsPatient: true,
  sells: true,
};

/** The probe rendered in the section, and a row's actions once it has. */
async function actionsFor(access: PrescriptionDrawerAccess, rx: PrescriptionRecord) {
  const view = renderPrescriptions(prescriptionsUrl(''), { ui: <Probe {...access} /> });
  await waitFor(() => expect(latest()).toBeDefined());
  return { view, actions: latest()?.(rx) ?? [] };
}

const ids = (actions: { id: string }[]) => actions.map((action) => action.id);
const select = (actions: { id: string; onSelect: () => void }[], id: string) =>
  actions.find((action) => action.id === id)?.onSelect();

beforeEach(() => {
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  printMock.mockClear();
  onDelete.mockReset();
  for (const fn of Object.values(rxServerApi)) fn.mockClear();
  vi.mocked(fetchMedicine).mockClear();
  storeRead.cutShort = false;
  captured.length = 0;
  server.allergies = [];
  server.fails = false;
  bookings.rows = [];
  bookings.fails = false;
  bookings.pending = null;
  bookings.denied = false;
  vi.mocked(fetchPersonAppointments).mockClear();
  resetRxWorld({ prescriptions: [DRAFT] });
});
afterEach(() => resetPrescriptionsMember());

describe('usePrescriptionRowActions (H:4753; Q19)', () => {
  it('offers a draft’s actions — Edit and Delete, no Print, no sale (bug 70) — to a member who may do all', async () => {
    const { actions } = await actionsFor(EVERYTHING, DRAFT);
    expect(ids(actions)).toEqual(['preview', 'copy', 'edit', 'delete']);
  });

  it('offers an approved one’s — the sale, no Edit, no Delete: it is final', async () => {
    const { actions } = await actionsFor(EVERYTHING, APPROVED);
    expect(ids(actions)).toEqual(['print', 'preview', 'copy', 'sell']);
  });

  it('gives a reader Print and Preview only — of a draft, Preview (bug 70)', async () => {
    const reader = { writes: false, approves: false, deletes: false, sells: false };
    const { actions } = await actionsFor(reader, APPROVED);
    expect(ids(actions)).toEqual(['print', 'preview']);
    expect(ids(latest()?.(DRAFT) ?? [])).toEqual(['preview']);
  });

  it('prints the sheet with the clinic, previews and edits by the URL', async () => {
    const { actions, view } = await actionsFor(EVERYTHING, DRAFT);
    select(latest()?.(APPROVED) ?? [], 'print');
    await waitFor(() => expect(printMock).toHaveBeenCalledTimes(1));
    expect(rxServerApi.fetchRxSheetClinic).toHaveBeenCalled();

    select(actions, 'preview');
    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe(
        prescriptionsUrl(`/${TEST_PRESCRIPTION_ID}`),
      ),
    );
    select(actions, 'edit');
    await waitFor(() =>
      expect(view.router.state.location.pathname).toBe(
        prescriptionsUrl(`/${TEST_PRESCRIPTION_ID}/edit`),
      ),
    );
  });

  it('says when a copied medicine matches an allergy, the copy still a draft (bug 69)', async () => {
    const line = APPROVED.items[0];
    if (!line) throw new Error('no line');
    const amoxy = { ...APPROVED, items: [{ ...line, medicineName: 'Amoxycillin 500' }] };
    server.allergies = ['Penicillin'];
    const { actions } = await actionsFor(EVERYTHING, amoxy);
    select(actions, 'copy');
    select(actions, 'copy');
    await waitFor(() =>
      expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(
        `Prescription copied as a draft. ${fsi('Amoxycillin 500')} matches the patient’s allergy to ${fsi('Penicillin')}.`,
      ),
    );
    expect(notifyMock.success).not.toHaveBeenCalled();
    expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1);
    expect(rxServerApi.approvePrescription).not.toHaveBeenCalled();
  });

  it('says when a copy could not be checked (bug 69)', async () => {
    server.fails = true;
    const { actions } = await actionsFor(EVERYTHING, APPROVED);
    select(actions, 'copy');
    await waitFor(() =>
      expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(
        'Prescription copied as a draft. Its medicines could not be checked against the patient’s allergies.',
      ),
    );
  });

  it('copies it as today’s draft and opens the sale of an approved one', async () => {
    const { actions } = await actionsFor(EVERYTHING, APPROVED);
    select(actions, 'copy');
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Prescription copied'),
    );
    expect(rxServerApi.createPrescription.mock.lastCall?.[0]).toMatchObject({
      patientId: APPROVED.patientId,
      fields: {
        doctorId: APPROVED.doctorId,
        date: appToday(),
        items: APPROVED.items,
        advice: APPROVED.advice,
      },
    });
    expect(rxServerApi.approvePrescription).not.toHaveBeenCalled();

    const { actions: again, view } = await actionsFor(EVERYTHING, APPROVED);
    select(again, 'sell');
    await waitFor(() =>
      expect(shownLocation(view.router).pathname).toBe(
        '/organization/acme/medical/sales/create',
      ),
    );
    expect(shownLocation(view.router).search).toMatchObject({
      prescription: APPROVED.id,
      customer: APPROVED.patientId,
    });
  });

  it('copies a tube an older line counted like tablets as one (bug 43)', async () => {
    const [line] = APPROVED.items;
    if (!line) throw new Error('no line');
    const daily = { ...line, doseMorning: 0, doseAfternoon: 0, doseNight: 1, sos: false };
    const gel = { ...daily, medicineName: 'Adapalene gel', days: 30, qty: 30 };
    const tablet = { ...gel, medicineName: 'Cetzine' };
    const { actions } = await actionsFor(EVERYTHING, {
      ...APPROVED,
      items: [gel, tablet],
    });
    rxServerApi.createPrescription.mockClear();
    select(actions, 'copy');
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
    expect(rxServerApi.createPrescription.mock.lastCall?.[0]).toMatchObject({
      fields: { items: [{ ...gel, qty: 1 }, tablet] },
    });
  });

  it('copies a medicine the store has removed as outside, a live one still linked (bug 97)', async () => {
    const [line] = APPROVED.items;
    if (!line) throw new Error('no line');
    const gone = {
      ...line,
      medicineId: 'med_gonecream0000000000000',
      medicineName: 'Gone Cream',
    };
    const live = {
      ...line,
      medicineId: 'med_ketoshampoo00000000000',
      medicineName: 'Keto',
    };
    resetRxWorld({
      prescriptions: [DRAFT],
      medicines: [{ id: live.medicineId, name: 'Keto', composition: null, stock: 3 }],
    });
    const { actions } = await actionsFor(EVERYTHING, {
      ...APPROVED,
      items: [gone, live],
    });
    select(actions, 'copy');
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
    expect(rxServerApi.createPrescription.mock.lastCall?.[0].fields.items).toEqual([
      { ...gone, medicineId: null },
      live,
    ]);
  });

  it('keeps a medicine added after the store was read linked — the server is asked (bug 97)', async () => {
    const [line] = APPROVED.items;
    if (!line) throw new Error('no line');
    const added = {
      ...line,
      medicineId: 'med_ketoshampoo00000000000',
      medicineName: 'Keto',
    };
    resetRxWorld({
      prescriptions: [DRAFT],
      medicines: [{ id: added.medicineId, name: 'Keto', composition: null, stock: 3 }],
    });
    // The store's copy was read before Keto was added
    rxServerApi.listRxMedicines.mockResolvedValueOnce([]);
    const { actions } = await actionsFor(EVERYTHING, { ...APPROVED, items: [added] });
    select(actions, 'copy');
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
    expect(fetchMedicine).toHaveBeenCalledWith(added.medicineId);
    expect(rxServerApi.createPrescription.mock.lastCall?.[0].fields.items).toEqual([
      added,
    ]);
  });

  it('copies the lines as written when the store’s read was cut short (bug 97)', async () => {
    const [line] = APPROVED.items;
    if (!line) throw new Error('no line');
    const gone = {
      ...line,
      medicineId: 'med_gonecream0000000000000',
      medicineName: 'Gone Cream',
    };
    storeRead.cutShort = true;
    const { actions } = await actionsFor(EVERYTHING, { ...APPROVED, items: [gone] });
    select(actions, 'copy');
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
    expect(fetchMedicine).not.toHaveBeenCalled();
    expect(rxServerApi.createPrescription.mock.lastCall?.[0].fields.items).toEqual([
      gone,
    ]);
  });

  it('copies the lines as written when the store cannot be read', async () => {
    const [line] = APPROVED.items;
    if (!line) throw new Error('no line');
    const gone = {
      ...line,
      medicineId: 'med_gonecream0000000000000',
      medicineName: 'Gone Cream',
    };
    rxServerApi.listRxMedicines.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { actions } = await actionsFor(EVERYTHING, { ...APPROVED, items: [gone] });
    select(actions, 'copy');
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
    expect(rxServerApi.createPrescription.mock.lastCall?.[0].fields.items).toEqual([
      gone,
    ]);
  });

  describe('the copy’s follow-up date (bug 190)', () => {
    const OLD = { ...APPROVED, followUpDate: '2026-01-05' };
    const inDays = (days: number) => addCivilDays(appToday(), days);
    const booked = (date: string, status: 'scheduled' | 'confirmed' = 'scheduled') =>
      appointmentRow({ date, status, contactId: TEST_CONTACT_ID });
    /** The file's follow-up `days` from today, as the API keeps it. */
    const fileFollowingUp = (days: number) =>
      patientFile({
        patient: patientRecord({ followUpAt: `${inDays(days)}T04:30:00.000Z` }),
      });

    /** The copy's fields, the file read as `file`. */
    async function copiedWith(file = patientFile()) {
      const view = renderPrescriptions(prescriptionsUrl(''), {
        file,
        ui: <Probe {...EVERYTHING} />,
      });
      await waitFor(() => expect(latest()).toBeDefined());
      select(latest()?.(OLD) ?? [], 'copy');
      await waitFor(() =>
        expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1),
      );
      view.unmount();
      return rxServerApi.createPrescription.mock.lastCall?.[0].fields;
    }

    it('takes the first visit booked after today, asked of the server now — never the old prescription’s date', async () => {
      bookings.rows = [booked(inDays(30)), booked(inDays(10), 'confirmed')];
      const fields = await copiedWith(fileFollowingUp(20));
      expect(fields?.followUpDate).toBe(inDays(10));
      expect(fetchPersonAppointments).toHaveBeenCalledWith(TEST_CONTACT_ID);
    });

    it('skips a visit booked for today to the next one', async () => {
      bookings.rows = [booked(appToday()), booked(inDays(7))];
      const fields = await copiedWith();
      expect(fields?.followUpDate).toBe(inDays(7));
    });

    it('else the file’s follow-up date when it is after today', async () => {
      bookings.rows = [booked(inDays(-3))];
      const fields = await copiedWith(fileFollowingUp(20));
      expect(fields?.followUpDate).toBe(inDays(20));
    });

    it('else none — a file date already past is not printed', async () => {
      const fields = await copiedWith(fileFollowingUp(-2));
      expect(fields?.followUpDate).toBeNull();
    });

    it('without appointment:read, the file’s date only: the bookings are never asked', async () => {
      bookings.denied = true;
      bookings.rows = [booked(inDays(5))];
      const fields = await copiedWith(fileFollowingUp(20));
      expect(fields?.followUpDate).toBe(inDays(20));
      expect(fetchPersonAppointments).not.toHaveBeenCalled();
    });

    it('a failed bookings read falls back to the file’s date — the copy still saves', async () => {
      bookings.fails = true;
      const fields = await copiedWith(fileFollowingUp(20));
      expect(fields?.followUpDate).toBe(inDays(20));
    });

    it('reads the file as the cache holds it now, as the kit does — not the copy on screen (m5)', async () => {
      const view = renderPrescriptions(prescriptionsUrl(''), {
        file: patientFile(),
        ui: <Probe {...EVERYTHING} />,
      });
      await waitFor(() => expect(latest()).toBeDefined());
      // A follow-up set since the file on screen was read
      view.queryClient.setQueryData(
        patientFileQueryKeys.detail(
          useOrganizationStore.getState().organizationId,
          patientFile().patient.id,
          true,
        ),
        fileFollowingUp(20),
      );
      select(latest()?.(OLD) ?? [], 'copy');
      await waitFor(() =>
        expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1),
      );
      expect(rxServerApi.createPrescription.mock.lastCall?.[0].fields.followUpDate).toBe(
        inDays(20),
      );
    });

    it('saves after four seconds with the file’s date when the bookings read never answers (m4)', async () => {
      bookings.pending = new Promise<void>(() => {});
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const view = renderPrescriptions(prescriptionsUrl(''), {
          file: fileFollowingUp(20),
          ui: <Probe {...EVERYTHING} />,
        });
        await waitFor(() => expect(latest()).toBeDefined());
        select(latest()?.(OLD) ?? [], 'copy');
        await waitFor(() => expect(fetchPersonAppointments).toHaveBeenCalled());
        await vi.advanceTimersByTimeAsync(RX_FOLLOW_UP_WAIT_MS - 500);
        expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1_000);
        await waitFor(() =>
          expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1),
        );
        expect(
          rxServerApi.createPrescription.mock.lastCall?.[0].fields.followUpDate,
        ).toBe(inDays(20));
        view.unmount();
      } finally {
        vi.useRealTimers();
      }
    });

    it('saves once when tapped twice while the bookings read is slow', async () => {
      let answer = () => undefined as void;
      bookings.pending = new Promise<void>((resolve) => {
        answer = resolve;
      });
      bookings.rows = [booked(inDays(10))];
      const { actions } = await actionsFor(EVERYTHING, OLD);
      select(actions, 'copy');
      select(actions, 'copy');
      await waitFor(() => expect(fetchPersonAppointments).toHaveBeenCalled());
      expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
      answer();
      await waitFor(() =>
        expect(notifyMock.success).toHaveBeenCalledWith('Prescription copied'),
      );
      expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1);
      expect(rxServerApi.createPrescription.mock.lastCall?.[0].fields.followUpDate).toBe(
        inDays(10),
      );
    });
  });

  it('asks before deleting', async () => {
    const { actions } = await actionsFor(EVERYTHING, DRAFT);
    select(actions, 'delete');
    expect(onDelete).toHaveBeenCalledWith(DRAFT);
  });
});
