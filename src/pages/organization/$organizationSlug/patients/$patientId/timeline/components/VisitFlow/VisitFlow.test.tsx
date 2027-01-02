import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type { OrganizationPermission } from '@/core/types/permissions.ts';
import type { Role } from '@/shared/api/app/app-schema.ts';
import {
  fetchPersonAppointments,
  moveAppointment,
} from '@/shared/api/app/appointments-api.ts';
import type { ClinicalNote } from '@/shared/api/app/clinical-notes-contracts.ts';
import { listInvoices } from '@/shared/api/app/invoices-api.ts';
import type { InvoiceRecord } from '@/shared/api/app/invoices-contracts.ts';
import type { OfferingRecord } from '@/shared/api/app/offerings-contracts.ts';
import { fetchPatientFile } from '@/shared/api/app/patient-file-api.ts';
import type { PatientFile } from '@/shared/api/app/patient-file-contracts.ts';
import { listPatientBoughtOfferings } from '@/shared/api/app/patient-packages-api.ts';
import type { PatientPackageRow } from '@/shared/api/app/patient-packages-contracts.ts';
import {
  approvePrescription,
  createPrescription,
  listRxMedicines,
} from '@/shared/api/app/prescriptions-api.ts';
import type {
  PrescriptionKit,
  PrescriptionRecord,
} from '@/shared/api/app/prescriptions-contracts.ts';
import { moveFloorStage } from '@/shared/api/app/today-api.ts';
import { TODAY_REFETCH_MS } from '@/shared/api/app/today-contracts.ts';
import {
  createTreatment,
  listPatientTreatments,
} from '@/shared/api/app/treatments-api.ts';
import type { TreatmentRecord } from '@/shared/api/app/treatments-contracts.ts';
import {
  fetchOpenVisit,
  fetchVisit,
  fetchVisitCheckNotes,
  recordVisitCheck,
  removeVisitCheck,
  setVisitPaused,
} from '@/shared/api/app/visits-api.ts';
import type { VisitRecord } from '@/shared/api/app/visits-contracts.ts';
import type { PatientFileSectionSlug } from '@/shared/app/patient-file-sections.ts';
import { PATIENT_FILE_SECTIONS } from '@/shared/app/patient-file-sections.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { RX_FOLLOW_UP_WAIT_MS } from '@/shared/hooks/usePrescriptions/index.ts';
import { PRESET_CODES } from '@/tests/utils/app-preset-codes.ts';
import {
  APPOINTMENT_NOW,
  APPOINTMENT_TODAY,
  appointmentRow,
  DOCTOR_NISHA,
} from '@/tests/utils/appointment-doubles.ts';
import { fsi } from '@/tests/utils/bidi-marks.ts';
import { offeringRecord } from '@/tests/utils/offering-doubles.ts';
import {
  patientFile,
  patientRecord,
  TEST_CONTACT_ID,
  TEST_PATIENT_ID,
} from '@/tests/utils/patient-doubles.ts';
import { invoiceRecord } from '@/tests/utils/payments-doubles.ts';
import { shownLocation } from '@/tests/utils/shown-location.ts';

import {
  patientFileUrl,
  renderInPatientFile,
  resetPatientFile,
} from '../../../__tests__/integration/patient-file-test-router.tsx';
import { VisitFlow } from './VisitFlow.tsx';

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    undo: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: notifyMock,
  TOAST_DURATION_MS: { default: 5_200, error: 9_000 },
}));

/** What clinozy-be holds for Priya's visit: its notes, Rx, sessions, packages, the kits. */
const world = vi.hoisted(() => ({
  visit: null as VisitRecord | null,
  notes: [] as ClinicalNote[],
  prescriptions: [] as PrescriptionRecord[],
  treatments: [] as TreatmentRecord[],
  packages: [] as PatientPackageRow[],
  kits: [] as PrescriptionKit[],
  invoices: [] as InvoiceRecord[],
  openInvoices: [] as InvoiceRecord[],
  offerings: [] as OfferingRecord[],
  failNotes: false,
  /** The file as the server holds it now, and the medical store's medicines. */
  file: null as PatientFile | null,
  medicines: [] as Awaited<ReturnType<typeof listRxMedicines>>,
  /**
   * The one-visit read's `has_prescription_to_fill` (VC20): an approved Rx of the visit still to
   * dispense; undefined when the server does not say.
   */
  rxToFill: false as boolean | undefined,
  /**
   * The person's bookings the server holds (bug 190) — `bookingsHeld` holds the read back (a slow
   * one), `bookingsFail` loses it.
   */
  bookings: [] as ReturnType<typeof appointmentRow>[],
  bookingsHeld: null as Promise<void> | null,
  bookingsFail: false,
}));
vi.mock('@/shared/api/app/invoices-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listInvoices: vi.fn(async () => ({
    rows: world.invoices,
    next: null,
    total: world.invoices.length,
    totals: null,
  })),
  fetchAllInvoices: vi.fn(async () => world.invoices),
  listOpenInvoices: vi.fn(async () => world.openInvoices),
}));
vi.mock('@/shared/api/app/offerings-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllOfferings: vi.fn(async () => world.offerings),
}));
vi.mock('@/shared/api/app/visits-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchOpenVisit: vi.fn(async () => world.visit),
  // The one visit by its id — the only read that says whether an Rx is still to fill.
  fetchVisit: vi.fn(async () =>
    world.visit && world.rxToFill !== undefined
      ? { ...world.visit, prescriptionToFill: world.rxToFill }
      : world.visit,
  ),
  fetchVisitCheckNotes: vi.fn(async () => {
    if (world.failNotes) throw new TypeError('Failed to fetch');
    return world.notes;
  }),
  recordVisitCheck: vi.fn(
    async ({ check, appointmentId }: { check: string; appointmentId: string }) => {
      const texts: Record<string, string> = {
        consent: 'Consent signed',
        photos: 'Before photos taken',
        allergies: 'Allergies & medicines checked',
      };
      const note: ClinicalNote = {
        id: `pcn_${check}`,
        patientId: 'pat_priya0000000000000000',
        kind: 'safety_check',
        text: texts[check] ?? check,
        appointmentId,
        diagnosisId: null,
        addedAt: new Date().toISOString(),
      };
      world.notes = [...world.notes, note];
      return note;
    },
  ),
  removeVisitCheck: vi.fn(async ({ noteId }: { noteId: string }) => {
    world.notes = world.notes.filter((note) => note.id !== noteId);
  }),
  setVisitPaused: vi.fn(async () => world.visit),
}));
vi.mock('@/shared/api/app/patient-file-api.ts', async (importOriginal) => {
  const { patientFile: file } = await import('@/tests/utils/patient-doubles.ts');
  return {
    ...(await importOriginal<object>()),
    fetchPatientFile: vi.fn(async () => world.file ?? file()),
  };
});
vi.mock('@/shared/api/app/prescriptions-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listPatientPrescriptions: vi.fn(async () => world.prescriptions),
  listPrescriptionKits: vi.fn(async () => world.kits),
  listRxMedicines: vi.fn(async () => world.medicines),
  createPrescription: vi.fn(
    async ({
      patientId,
      fields,
      appointmentId,
    }: {
      patientId: string;
      fields: Pick<PrescriptionRecord, 'doctorId' | 'date' | 'items'>;
      appointmentId: string | null;
    }) => {
      const record = {
        id: 'rx_new000000000000000000',
        seq: 512,
        patientId,
        appointmentId,
        advice: null,
        labReport: null,
        procedureToday: null,
        followUpDate: null,
        status: 'draft',
        approvedAt: null,
        approvedById: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        ...fields,
      } satisfies PrescriptionRecord;
      world.prescriptions = [record, ...world.prescriptions];
      return record;
    },
  ),
  approvePrescription: vi.fn(async () => {
    const [record] = world.prescriptions;
    if (!record) throw new Error('nothing to approve');
    return { ...record, status: 'approved' };
  }),
}));
vi.mock('@/shared/api/app/treatments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listPatientTreatments: vi.fn(async () => world.treatments),
  createTreatment: vi.fn(
    async ({
      patientId,
      input,
    }: {
      patientId: string;
      input: Omit<TreatmentRecord, 'id'>;
    }) => {
      const [last] = world.treatments;
      if (!last) throw new Error('no session to repeat');
      const record: TreatmentRecord = {
        ...last,
        ...input,
        id: 'trt_new00000000000000000',
        patientId,
        appointmentId: input.appointmentId ?? null,
      };
      world.treatments = [record, ...world.treatments];
      return record;
    },
  ),
}));
vi.mock('@/shared/api/app/patient-packages-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listPatientBoughtOfferings: vi.fn(async () =>
    world.packages.map((row) => ({ ...row, isPackage: row.sessionsTotal > 1 })),
  ),
}));
vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => {
  const { appointmentRow: row } = await import('@/tests/utils/appointment-doubles.ts');
  return {
    ...(await importOriginal<object>()),
    fetchPersonAppointments: vi.fn(async () => {
      if (world.bookingsHeld) await world.bookingsHeld;
      if (world.bookingsFail) throw new TypeError('Failed to fetch');
      return world.bookings;
    }),
    moveAppointment: vi.fn(async () => {
      world.visit = null;
      return row({ status: 'completed' });
    }),
  };
});
vi.mock('@/shared/api/app/today-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  moveFloorStage: vi.fn(async () => undefined),
}));
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => {
  const { DOCTOR_NISHA: nisha, DOCTOR_ARJUN: arjun } =
    await import('@/tests/utils/appointment-doubles.ts');
  return {
    ...(await importOriginal<object>()),
    fetchTeamDirectory: vi.fn(async () => [nisha, arjun]),
  };
});
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(async () => 'mem_nisha0000000000000000'),
}));

const APPOINTMENT_ID = 'appt_priya0000000000000000';
const PACKAGE_ID = 'poff_lhr0000000000000000';

/** The clinic's one consultation, ₹500. */
const CONSULTATION = offeringRecord({
  id: 'off_consult00000000000000',
  name: 'Skin consultation',
  category: 'consultation',
  isActive: true,
  branchIds: [],
});

/** Priya's visit today — checked in, with Dr. Nisha, for a booking of `type`. */
function visitOf(
  overrides: Partial<VisitRecord> = {},
  type: VisitRecord['booking']['type'] = 'follow_up',
) {
  return {
    appointmentId: APPOINTMENT_ID,
    booking: appointmentRow({
      id: APPOINTMENT_ID,
      contactId: TEST_CONTACT_ID,
      patientId: TEST_PATIENT_ID,
      date: APPOINTMENT_TODAY,
      status: 'checked_in',
      type,
      visitStage: 'with_doctor',
    }),
    stage: 'with_doctor',
    stageAt: '2026-10-03T03:35:00.000Z',
    pausedAt: null,
    ...overrides,
  } satisfies VisitRecord;
}

/** Her last laser session — session 3, before today. */
function lastSession(overrides: Partial<TreatmentRecord> = {}): TreatmentRecord {
  return {
    id: 'trt_last00000000000000000',
    patientId: TEST_PATIENT_ID,
    appointmentId: 'appt_old000000000000000000',
    offeringId: 'off_lhr00000000000000000',
    name: 'Laser hair reduction',
    template: 'skin',
    performedAt: '2026-09-20T05:00:00.000Z',
    doctorId: DOCTOR_NISHA.id,
    therapistId: null,
    bodyParts: ['legs'],
    sessionNumber: 3,
    parameters: { machine: 'GentleMax', power: '18 J/cm²', wavelength: '755' },
    remark: null,
    aftercareCall: 'in_two_days',
    packageId: null,
    isBilled: false,
    status: 'done',
    reversedReason: null,
    reversedAt: null,
    latestCheckIn: null,
    createdAt: '2026-09-20T05:00:00.000Z',
    updatedAt: '2026-09-20T05:00:00.000Z',
    ...overrides,
  };
}

/** A safety-check note already at the visit. */
const checkNote = (id: string, text: string): ClinicalNote => ({
  id,
  patientId: TEST_PATIENT_ID,
  kind: 'safety_check',
  text,
  appointmentId: APPOINTMENT_ID,
  diagnosisId: null,
  addedAt: '2026-10-03T03:40:00.000Z',
});

const HAIR_FALL_KIT: PrescriptionKit = {
  id: 'rxk_hairfall0000000000000',
  name: 'Hair fall kit',
  items: [
    {
      medicineId: null,
      medicineName: 'Minoxidil 5%',
      doseMorning: 1,
      doseAfternoon: 0,
      doseNight: 1,
      sos: false,
      meal: null,
      timing: null,
      timingText: null,
      bodyPart: null,
      bodyPartText: null,
      qty: 1,
      remarks: null,
    },
  ],
};

/**
 * The flow for a member holding the `role` preset's codes (or exactly `codes`), in the file
 * at `timeline?visit=open` — where the Overview mounts it — on `visit`.
 */
async function openFlow({
  role = 'owner',
  codes,
  visit = visitOf(),
  viewable = PATIENT_FILE_SECTIONS,
  file = patientFile(),
}: {
  role?: Role;
  /** Exactly these codes instead of the `role` preset's. */
  codes?: readonly OrganizationPermission[];
  visit?: VisitRecord;
  viewable?: readonly PatientFileSectionSlug[];
  file?: ReturnType<typeof patientFile>;
} = {}) {
  world.visit = visit;
  const user = userEvent.setup();
  const view = renderInPatientFile(<VisitFlow visit={visit} />, {
    role,
    codes,
    file,
    section: 'timeline',
    viewable,
  });
  await act(() =>
    view.router.navigate({
      href: patientFileUrl(TEST_PATIENT_ID, '/timeline?visit=open'),
    }),
  );
  await screen.findByTestId('visit-flow');
  return { user, ...view };
}

/** One of Priya's bought offerings (the mock marks one of more than one session a package). */
function purchase(overrides: Partial<PatientPackageRow> = {}): PatientPackageRow {
  return {
    id: PACKAGE_ID,
    offeringId: 'off_lhr00000000000000000',
    name: 'Laser hair reduction',
    sessionsTotal: 1,
    sessionsUsed: 1,
    sessionsLeft: 0,
    status: 'used_up',
    validUntil: null,
    invoiceId: 'invc_visit0000000000000000',
    createdAt: '2026-10-03T04:00:00.000Z',
    updatedAt: '2026-10-03T04:00:00.000Z',
    ...overrides,
  };
}

const step = (name: string) => screen.getByTestId(`visit-flow-step-${name}`);
const stateOf = () =>
  Object.fromEntries(
    ['checks', 'rx', 'treatment'].map((name) => [
      name,
      step(name).getAttribute('data-state'),
    ]),
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(APPOINTMENT_NOW);
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  Object.assign(world, {
    visit: null,
    notes: [],
    prescriptions: [],
    treatments: [lastSession()],
    packages: [],
    kits: [HAIR_FALL_KIT],
    invoices: [],
    openInvoices: [],
    offerings: [CONSULTATION],
    failNotes: false,
    file: null,
    medicines: [],
    rxToFill: false,
    bookings: [],
    bookingsHeld: null,
    bookingsFail: false,
  });
});
afterEach(() => {
  resetPatientFile();
  vi.useRealTimers();
  vi.mocked(moveFloorStage).mockClear();
  vi.mocked(moveAppointment).mockClear();
  vi.mocked(fetchVisit).mockClear();
  vi.mocked(listPatientTreatments).mockClear();
  vi.mocked(fetchOpenVisit).mockClear();
  vi.mocked(fetchPersonAppointments).mockClear();
  vi.mocked(createPrescription).mockClear();
  vi.mocked(approvePrescription).mockClear();
  vi.mocked(createTreatment).mockClear();
  vi.mocked(recordVisitCheck).mockClear();
  vi.mocked(removeVisitCheck).mockClear();
  vi.mocked(setVisitPaused).mockClear();
  vi.mocked(fetchVisitCheckNotes).mockClear();
  vi.mocked(listInvoices)
    .mockReset()
    .mockImplementation(async () => ({
      rows: world.invoices,
      next: null,
      total: world.invoices.length,
      totals: null,
    }));
});

describe('VisitFlow (KICKOFF §6.6 Visit flow; H:758–768) on clinozy-be', () => {
  it('shows the five steps on the visit’s records, the checks current', async () => {
    const { container } = await openFlow();
    const flow = screen.getByTestId('visit-flow');
    expect(within(flow).getByText('Visit in progress')).toBeInTheDocument();
    // Invoice and Collect join once the member's Payments access is known.
    await waitFor(() =>
      expect(
        within(flow)
          .getAllByRole('heading', { level: 3 })
          .map((heading) => heading.textContent),
      ).toEqual(['Check-in & safety', 'Prescription', 'Treatment', 'Invoice', 'Collect']),
    );
    await waitFor(() => expect(step('checks')).toHaveTextContent('3 checks left'));
    expect(stateOf()).toEqual({ checks: 'current', rx: 'later', treatment: 'later' });
    expect(step('rx')).toHaveTextContent('One tap from a kit, or write one');
    expect(
      await within(step('treatment')).findByTestId('visit-flow-repeat'),
    ).toHaveTextContent('⚡ Repeat · Laser hair reduction · session 4');
    expect(step('treatment')).toHaveTextContent(
      'Last settings: GentleMax · 18 J/cm² · 755 nm',
    );
    // Nothing recorded at the visit yet: nothing to bill, nothing to collect (D156).
    await waitFor(() => expect(step('invoice')).toHaveTextContent('Nothing to bill yet'));
    expect(step('collect')).toHaveTextContent('Invoice the visit first');
    expect(listInvoices).toHaveBeenCalledWith(
      { patientId: TEST_PATIENT_ID, day: APPOINTMENT_TODAY },
      undefined,
    );
    // The share goes (§6 #26).
    expect(screen.queryByText('Share Rx, invoice & photos')).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it.each([
    [{ allergies: ['Penicillin', 'Latex'] }, 'Penicillin · Latex'],
    [{ allergies: [], hasNoKnownAllergies: true }, 'No known allergies'],
    [{ allergies: [] }, 'Not asked yet'],
    [{ allergies: null, hasNoKnownAllergies: null }, 'Asked at every visit'],
  ])('says %j beside the allergies check (bug 69)', async (saved, words) => {
    await openFlow({ file: patientFile({ patient: patientRecord(saved) }) });
    expect(await screen.findByTestId('visit-flow-check-allergies')).toHaveTextContent(
      words,
    );
  });

  describe('a kit for an allergic patient (bug 69, PF22)', () => {
    /** Bactrim names no sulfa: only the store's composition does. */
    const SULFA_KIT: PrescriptionKit = {
      ...HAIR_FALL_KIT,
      id: 'rxk_infection0000000000000',
      name: 'Infection kit',
      items: HAIR_FALL_KIT.items.map((item) => ({ ...item, medicineName: 'Bactrim' })),
    };
    const BACTRIM = {
      id: 'med_bactrim0000000000000000',
      name: 'Bactrim',
      composition: 'Sulfamethoxazole 400 mg + Trimethoprim 80 mg',
      stock: 3,
    };
    const fileWith = (allergies: string[] | null) =>
      patientFile({ patient: patientRecord({ allergies }) });
    const createUrl = patientFileUrl(TEST_PATIENT_ID, '/prescriptions/create');

    /** The flow on `opened`'s read, the server holding `now`, and the kit's chip. */
    async function openWithKit(now: string[] | null, opened = now) {
      world.kits = [SULFA_KIT];
      world.medicines = [BACTRIM] as typeof world.medicines;
      world.file = fileWith(now);
      const view = await openFlow({ role: 'doctor', file: fileWith(opened) });
      return { ...view, kit: await screen.findByTestId('visit-flow-kit') };
    }

    it('opens the drawer with the kit instead of saving, and says why — once on a double tap', async () => {
      const { user, router, kit } = await openWithKit(['Sulfa drugs']);
      const opened = vi.spyOn(router, 'navigate');
      await user.dblClick(kit);
      await waitFor(() => expect(router.state.location.pathname).toBe(createUrl));
      expect(router.state.location.search).toEqual({
        visit: 'open',
        appointment: APPOINTMENT_ID,
        kit: SULFA_KIT.id,
      });
      expect(opened).toHaveBeenCalledTimes(1);
      expect(createPrescription).not.toHaveBeenCalled();
      expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(
        `${fsi('Infection kit')} is not saved yet: ${fsi('Bactrim')} matches the patient’s allergy to ${fsi('Sulfa drugs')}.`,
      );
    });

    it('sees an allergy a colleague wrote after the file was opened', async () => {
      const { user, router, kit } = await openWithKit(['Sulfa drugs'], []);
      await user.click(kit);
      await waitFor(() => expect(router.state.location.pathname).toBe(createUrl));
      expect(createPrescription).not.toHaveBeenCalled();
    });

    it('waits for the store’s medicines before it decides', async () => {
      const { user, router, kit } = await openWithKit(['Sulfa drugs']);
      let answer: (() => void) | undefined;
      vi.mocked(listRxMedicines).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = () => resolve(world.medicines);
          }),
      );
      await user.click(kit);
      await waitFor(() => expect(answer).toBeDefined());
      expect(createPrescription).not.toHaveBeenCalled();
      expect(router.state.location.pathname).not.toBe(createUrl);
      await act(async () => answer?.());
      await waitFor(() => expect(router.state.location.pathname).toBe(createUrl));
      expect(createPrescription).not.toHaveBeenCalled();
    });

    it('leaves the next patient’s file as it is when the check is answered late (bug 62)', async () => {
      const { user, router, kit } = await openWithKit(['Sulfa drugs']);
      let answer: (() => void) | undefined;
      vi.mocked(listRxMedicines).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = () => resolve(world.medicines);
          }),
      );
      await user.click(kit);
      await waitFor(() => expect(answer).toBeDefined());
      const next = patientFileUrl('pat_bharat000000000000000', '/timeline');
      await act(() => router.navigate({ href: next }));
      await act(async () => answer?.());
      await waitFor(() => expect(notifyMock.warning).toHaveBeenCalled());
      // "The patient" of the words is the one left, not the one open now.
      expect(notifyMock.warning).toHaveBeenLastCalledWith(
        expect.stringContaining('is not saved yet'),
        { description: 'Priya Shah' },
      );
      expect(router.state.location.pathname).toBe(next);
      expect(createPrescription).not.toHaveBeenCalled();
    });

    it('leaves a bill opened over the flow meanwhile as it is (bug 62)', async () => {
      const { user, router, kit } = await openWithKit(['Sulfa drugs']);
      let answer: (() => void) | undefined;
      vi.mocked(listRxMedicines).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = () => resolve(world.medicines);
          }),
      );
      await user.click(kit);
      await waitFor(() => expect(answer).toBeDefined());
      const next = `${router.state.location.pathname}?visit=open&dialog=invoices%2Fcreate`;
      await act(() => router.navigate({ href: next }));
      await act(async () => answer?.());
      await waitFor(() => expect(notifyMock.warning).toHaveBeenCalled());
      // "The patient" of the words is the one left, not the one open now.
      expect(notifyMock.warning).toHaveBeenLastCalledWith(
        expect.stringContaining('is not saved yet'),
        { description: 'Priya Shah' },
      );
      expect(router.state.location.href).toBe(next);
      expect(createPrescription).not.toHaveBeenCalled();
    });

    it.each(['the store', 'the file'])(
      'never saves blind when %s cannot be read',
      async (what) => {
        const { user, router, kit } = await openWithKit(['Sulfa drugs']);
        if (what === 'the store') {
          vi.mocked(listRxMedicines).mockRejectedValueOnce(
            new TypeError('Failed to fetch'),
          );
        } else {
          vi.mocked(fetchPatientFile).mockRejectedValueOnce(
            new TypeError('Failed to fetch'),
          );
        }
        await user.click(kit);
        await waitFor(() => expect(router.state.location.pathname).toBe(createUrl));
        expect(createPrescription).not.toHaveBeenCalled();
        expect(notifyMock.warning).toHaveBeenCalledWith(
          `${fsi('Infection kit')} is not saved yet: its medicines could not be checked against the patient’s allergies.`,
        );
      },
    );

    it.each([
      ['another allergy', ['Latex']],
      ['no allergy', []],
      ['allergies the member may not see', null],
    ])('saves in one tap with %s, once on a double tap', async (_, allergies) => {
      const { user, router, kit } = await openWithKit(allergies);
      await user.dblClick(kit);
      await waitFor(() =>
        expect(notifyMock.success).toHaveBeenCalledWith('Infection kit prescribed'),
      );
      expect(createPrescription).toHaveBeenCalledTimes(1);
      expect(router.state.location.pathname).not.toBe(createUrl);
    });
  });

  it('holds the treatment until the checks are done, then repeats the last session and moves the visit on', async () => {
    const { user } = await openFlow();
    await user.click(await screen.findByTestId('visit-flow-repeat'));
    expect(notifyMock.info).toHaveBeenCalledWith('Finish check-in first');
    expect(createTreatment).not.toHaveBeenCalled();

    for (const check of ['consent', 'photos', 'allergies']) {
      const tile = screen.getByTestId(`visit-flow-check-${check}`);
      await user.click(tile);
      await waitFor(() => expect(tile).toHaveAttribute('aria-checked', 'true'));
      await waitFor(() => expect(tile).not.toBeDisabled());
    }
    expect(vi.mocked(recordVisitCheck).mock.calls.map(([vars]) => vars.check)).toEqual([
      'consent',
      'photos',
      'allergies',
    ]);
    expect(recordVisitCheck).toHaveBeenCalledWith(
      expect.objectContaining({
        patientId: TEST_PATIENT_ID,
        appointmentId: APPOINTMENT_ID,
      }),
    );
    await waitFor(() => expect(step('checks')).toHaveAttribute('data-state', 'done'));
    expect(step('checks')).toHaveTextContent('All checks done');
    expect(step('rx')).toHaveAttribute('data-state', 'current');

    await user.click(screen.getByTestId('visit-flow-repeat'));
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith(
        'Session 4 recorded with last settings',
      ),
    );
    expect(vi.mocked(createTreatment).mock.calls[0]?.[0]).toMatchObject({
      patientId: TEST_PATIENT_ID,
      input: {
        name: 'Laser hair reduction',
        sessionNumber: 4,
        bodyParts: ['legs'],
        aftercareCall: 'in_two_days',
        appointmentId: APPOINTMENT_ID,
        packageId: null,
      },
    });
    // Q8 (the plan's proposal): a session takes the visit to Checkout.
    await waitFor(() =>
      expect(moveFloorStage).toHaveBeenCalledWith(
        expect.objectContaining({ appointmentId: APPOINTMENT_ID, stage: 'checkout' }),
      ),
    );
    await waitFor(() => expect(step('treatment')).toHaveAttribute('data-state', 'done'));
    expect(step('treatment')).toHaveTextContent('Laser hair reduction · session 4');
    // The visit has its session: a second one is a new treatment.
    expect(screen.queryByTestId('visit-flow-repeat')).not.toBeInTheDocument();
  });

  it('repeats on the package while it can still spend a session, and shows its pill', async () => {
    world.treatments = [lastSession({ packageId: PACKAGE_ID })];
    world.packages = [
      {
        id: PACKAGE_ID,
        offeringId: 'off_lhrpack000000000000000',
        name: 'LHR Legs · 6 sessions',
        sessionsTotal: 6,
        sessionsUsed: 3,
        sessionsLeft: 3,
        status: 'active',
        validUntil: null,
        invoiceId: 'invc_lhr0000000000000000',
        createdAt: '2026-09-01T05:00:00.000Z',
        updatedAt: '2026-09-20T05:00:00.000Z',
      },
    ];
    world.notes = [
      checkNote('pcn_consent', 'Consent signed'),
      checkNote('pcn_photos', 'Before photos taken'),
      checkNote('pcn_allergies', 'Allergies & medicines checked'),
    ];
    const { user } = await openFlow();
    expect(
      await within(step('treatment')).findByText(
        'Uses 1 session of LHR Legs · 6 sessions',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(step('checks')).toHaveAttribute('data-state', 'done'));
    await user.click(screen.getByTestId('visit-flow-repeat'));
    await waitFor(() => expect(createTreatment).toHaveBeenCalledTimes(1));
    expect(vi.mocked(createTreatment).mock.calls[0]?.[0].input.packageId).toBe(
      PACKAGE_ID,
    );
  });

  it('unticks a check — its note removed — the tile itself the way back', async () => {
    world.notes = [checkNote('pcn_consent', 'Consent signed')];
    const { user } = await openFlow();
    const tile = screen.getByTestId('visit-flow-check-consent');
    await waitFor(() => expect(tile).toHaveAttribute('aria-checked', 'true'));
    expect(step('checks')).toHaveTextContent('2 checks left');
    await user.click(tile);
    await waitFor(() => expect(tile).toHaveAttribute('aria-checked', 'false'));
    expect(removeVisitCheck).toHaveBeenCalledWith({
      patientId: TEST_PATIENT_ID,
      noteId: 'pcn_consent',
    });
  });

  it('lets a Doctor tick a check but not untick one — that deletes its note (VC8)', async () => {
    world.notes = [checkNote('pcn_consent', 'Consent signed')];
    const { user } = await openFlow({ role: 'doctor' });
    const ticked = screen.getByTestId('visit-flow-check-consent');
    await waitFor(() => expect(ticked).toHaveAttribute('aria-checked', 'true'));
    expect(ticked).toBeDisabled();
    await user.click(ticked);
    expect(ticked).toHaveAttribute('aria-checked', 'true');
    expect(removeVisitCheck).not.toHaveBeenCalled();

    const photos = screen.getByTestId('visit-flow-check-photos');
    expect(photos).toBeEnabled();
    await user.click(photos);
    await waitFor(() => expect(photos).toHaveAttribute('aria-checked', 'true'));
    expect(recordVisitCheck).toHaveBeenCalledTimes(1);
    // Now ticked, it stays so for the Doctor.
    await waitFor(() => expect(photos).toBeDisabled());
  });

  it('lets an Admin untick a check', async () => {
    world.notes = [checkNote('pcn_consent', 'Consent signed')];
    const { user } = await openFlow({ role: 'admin' });
    const tile = screen.getByTestId('visit-flow-check-consent');
    await waitFor(() => expect(tile).toHaveAttribute('aria-checked', 'true'));
    expect(tile).toBeEnabled();
    await user.click(tile);
    await waitFor(() => expect(tile).toHaveAttribute('aria-checked', 'false'));
    expect(removeVisitCheck).toHaveBeenCalledTimes(1);
  });

  it('prescribes a kit in one tap for a doctor — approved, at the visit — and moves the visit on', async () => {
    const { user } = await openFlow({ role: 'doctor' });
    const [kit] = await screen.findAllByTestId('visit-flow-kit');
    if (!kit) throw new Error('no kit');
    expect(kit).toHaveTextContent('⚡ Hair fall kit');
    await user.click(kit);
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Hair fall kit prescribed'),
    );
    expect(vi.mocked(createPrescription).mock.calls[0]?.[0]).toMatchObject({
      patientId: TEST_PATIENT_ID,
      appointmentId: APPOINTMENT_ID,
      fields: {
        doctorId: DOCTOR_NISHA.id,
        date: APPOINTMENT_TODAY,
        items: HAIR_FALL_KIT.items,
        advice: null,
      },
    });
    // Q19: a doctor's save is approved.
    expect(approvePrescription).toHaveBeenCalledTimes(1);
    // Q8: a consultation's Rx takes it to Checkout — no session is due.
    await waitFor(() =>
      expect(moveFloorStage).toHaveBeenCalledWith(
        expect.objectContaining({ appointmentId: APPOINTMENT_ID, stage: 'checkout' }),
      ),
    );
    await waitFor(() => expect(step('rx')).toHaveTextContent('Minoxidil 5%'));
    expect(step('rx')).toHaveAttribute('data-state', 'done');
  });

  describe('the one-tap kit Rx’s follow-up date (bug 190, review V)', () => {
    const NEXT_VISIT = '2026-10-14';
    const booked = (date: string) =>
      appointmentRow({ date, status: 'scheduled', contactId: TEST_CONTACT_ID });
    /** The file's follow-up, 20 Oct at the clinic. */
    const followingUp = patientFile({
      patient: patientRecord({ followUpAt: '2026-10-20T04:30:00.000Z' }),
    });
    /** The follow-up the kit's one tap saved, the file as the server holds it at the tap. */
    async function prescribedWith(
      now: PatientFile,
      {
        opened = now,
        codes,
      }: { opened?: PatientFile; codes?: readonly OrganizationPermission[] } = {},
    ) {
      world.file = now;
      const { user } = await openFlow({ role: 'doctor', codes, file: opened });
      const kit = await screen.findByTestId('visit-flow-kit');
      const readsBefore = vi.mocked(fetchPatientFile).mock.calls.length;
      await user.click(kit);
      await waitFor(() => expect(createPrescription).toHaveBeenCalledTimes(1));
      // The file's reads from the tap to the save
      const [saved = 0] = vi.mocked(createPrescription).mock.invocationCallOrder;
      const reads = vi
        .mocked(fetchPatientFile)
        .mock.invocationCallOrder.slice(readsBefore)
        .filter((order) => order < saved).length;
      return {
        followUp: vi.mocked(createPrescription).mock.calls[0]?.[0].fields.followUpDate,
        reads,
      };
    }

    it('takes the first visit booked after today, the bookings asked of the server at the tap', async () => {
      world.bookings = [booked('2026-10-30'), booked(NEXT_VISIT)];
      expect((await prescribedWith(followingUp)).followUp).toBe(NEXT_VISIT);
      expect(fetchPersonAppointments).toHaveBeenCalledWith(TEST_CONTACT_ID);
    });

    it('skips the visit booked for today — the one the Rx is written at — to the next', async () => {
      world.bookings = [booked(APPOINTMENT_TODAY), booked(NEXT_VISIT)];
      expect((await prescribedWith(patientFile())).followUp).toBe(NEXT_VISIT);
    });

    it('else the file’s follow-up date', async () => {
      expect((await prescribedWith(followingUp)).followUp).toBe('2026-10-20');
    });

    it('else none', async () => {
      expect((await prescribedWith(patientFile())).followUp).toBeNull();
    });

    it('without appointment:read, the file’s date only — the bookings are never asked', async () => {
      world.bookings = [booked(NEXT_VISIT)];
      const codes = PRESET_CODES.doctor.filter((code) => code !== 'appointment:read');
      expect((await prescribedWith(followingUp, { codes })).followUp).toBe('2026-10-20');
      expect(fetchPersonAppointments).not.toHaveBeenCalled();
    });

    it('a failed bookings read falls back to the file’s date — the kit still saves', async () => {
      world.bookingsFail = true;
      expect((await prescribedWith(followingUp)).followUp).toBe('2026-10-20');
    });

    it('reads the file the allergy check has just read — no file read of its own', async () => {
      // A follow-up set since the file on screen was read
      const { followUp, reads } = await prescribedWith(followingUp, {
        opened: patientFile(),
      });
      expect(followUp).toBe('2026-10-20');
      // One read from the tap to the save: the allergy check's
      expect(reads).toBe(1);
    });

    it('saves after four seconds with the file’s date when the bookings read never answers (m4)', async () => {
      world.bookingsHeld = new Promise<void>(() => {});
      world.bookings = [booked(NEXT_VISIT)];
      world.file = followingUp;
      const { user } = await openFlow({ role: 'doctor', file: followingUp });
      const kit = await screen.findByTestId('visit-flow-kit');
      const now = Date.now();
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(now);
      await user.click(kit);
      await waitFor(() => expect(fetchPersonAppointments).toHaveBeenCalled());
      await act(() => vi.advanceTimersByTimeAsync(RX_FOLLOW_UP_WAIT_MS - 500));
      expect(createPrescription).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(1_000));
      await waitFor(() => expect(createPrescription).toHaveBeenCalledTimes(1));
      expect(vi.mocked(createPrescription).mock.calls[0]?.[0].fields.followUpDate).toBe(
        '2026-10-20',
      );
    });

    it('saves once when tapped twice while the bookings read is slow', async () => {
      let answer = () => undefined as void;
      world.bookingsHeld = new Promise<void>((resolve) => {
        answer = resolve;
      });
      world.bookings = [booked(NEXT_VISIT)];
      const { user } = await openFlow({ role: 'doctor' });
      const kit = await screen.findByTestId('visit-flow-kit');
      await user.click(kit);
      await user.click(kit);
      await waitFor(() => expect(fetchPersonAppointments).toHaveBeenCalled());
      expect(createPrescription).not.toHaveBeenCalled();
      act(() => answer());
      await waitFor(() =>
        expect(notifyMock.success).toHaveBeenCalledWith('Hair fall kit prescribed'),
      );
      expect(createPrescription).toHaveBeenCalledTimes(1);
      expect(vi.mocked(createPrescription).mock.calls[0]?.[0].fields.followUpDate).toBe(
        NEXT_VISIT,
      );
    });
  });

  it('gives one tube of a kit whose older line counted it like tablets (bug 43)', async () => {
    const [line] = HAIR_FALL_KIT.items;
    if (!line) throw new Error('no line');
    const gel = { ...line, medicineName: 'Adapalene gel', doseMorning: 0, days: 30 };
    const tablet = { ...gel, medicineName: 'Cetzine', qty: 30 };
    world.kits = [{ ...HAIR_FALL_KIT, items: [{ ...gel, qty: 30 }, tablet] }];
    const { user } = await openFlow({ role: 'doctor' });
    await user.click(await screen.findByTestId('visit-flow-kit'));
    await waitFor(() => expect(createPrescription).toHaveBeenCalledTimes(1));
    expect(vi.mocked(createPrescription).mock.calls[0]?.[0].fields.items).toEqual([
      { ...gel, qty: 1 },
      tablet,
    ]);
  });

  it('writes a prescription in the drawer, the flow kept behind it', async () => {
    const { user, router } = await openFlow({ role: 'doctor' });
    await user.click(await screen.findByTestId('visit-flow-write-rx'));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        patientFileUrl(TEST_PATIENT_ID, '/prescriptions/create'),
      ),
    );
    expect(router.state.location.search).toEqual({
      visit: 'open',
      appointment: APPOINTMENT_ID,
    });
  });

  it('pauses — out of the flow, the visit left open — and resumes a paused visit', async () => {
    const { user, router } = await openFlow();
    await user.click(await screen.findByTestId('visit-flow-pause'));
    await waitFor(() => expect(router.state.location.search).toEqual({}));
    expect(setVisitPaused).toHaveBeenCalledWith(
      expect.objectContaining({ appointmentId: APPOINTMENT_ID, paused: true }),
    );
  });

  it('shows a paused visit as paused, with Resume', async () => {
    const { user } = await openFlow({
      visit: visitOf({ pausedAt: '2026-10-03T03:50:00.000Z' }),
    });
    expect(screen.queryByTestId('visit-flow-pause')).not.toBeInTheDocument();
    await user.click(await screen.findByTestId('visit-flow-resume'));
    await waitFor(() =>
      expect(setVisitPaused).toHaveBeenCalledWith(
        expect.objectContaining({ appointmentId: APPOINTMENT_ID, paused: false }),
      ),
    );
  });

  it('completes the visit with what it did — the package session, the follow-up', async () => {
    world.treatments = [
      lastSession({
        id: 'trt_today00000000000000',
        appointmentId: APPOINTMENT_ID,
        sessionNumber: 4,
        packageId: PACKAGE_ID,
      }),
    ];
    // A package of six — its fourth session spent today.
    world.packages = [purchase({ sessionsTotal: 6, sessionsUsed: 4, sessionsLeft: 2 })];
    world.prescriptions = [
      {
        id: 'rx_today000000000000000',
        seq: 511,
        patientId: TEST_PATIENT_ID,
        appointmentId: APPOINTMENT_ID,
        doctorId: DOCTOR_NISHA.id,
        date: APPOINTMENT_TODAY,
        items: HAIR_FALL_KIT.items,
        advice: null,
        labReport: null,
        procedureToday: null,
        followUpDate: '2026-10-26',
        status: 'approved',
        approvedAt: '2026-10-03T03:45:00.000Z',
        approvedById: DOCTOR_NISHA.id,
        createdAt: '2026-10-03T03:45:00.000Z',
        updatedAt: '2026-10-03T03:45:00.000Z',
      },
    ];
    const { user } = await openFlow();
    await waitFor(() => expect(step('treatment')).toHaveAttribute('data-state', 'done'));
    await waitFor(() => expect(step('rx')).toHaveAttribute('data-state', 'done'));
    await user.click(await screen.findByTestId('visit-flow-complete'));
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith(
        'Visit completed · 1 package session used · follow-up set for 26 Oct',
      ),
    );
    expect(moveAppointment).toHaveBeenCalledWith(
      expect.objectContaining({ appointmentId: APPOINTMENT_ID, route: 'complete' }),
    );
  });

  it('says "Nothing to bill" while the visit has no session to bill, opening nothing', async () => {
    const { user, router } = await openFlow();
    await waitFor(() => expect(step('invoice')).toHaveTextContent('Nothing to bill yet'));
    await user.click(screen.getByTestId('visit-flow-create-invoice'));
    await waitFor(() => expect(notifyMock.info).toHaveBeenCalledWith('Nothing to bill'));
    expect(router.state.location.search).toEqual({ visit: 'open' });
  });

  it('bills the visit’s sessions in the Invoice drawer over the flow', async () => {
    world.treatments = [
      lastSession({ id: 'trt_today0000000000000000', appointmentId: APPOINTMENT_ID }),
      lastSession(),
    ];
    const { user, router } = await openFlow();
    await waitFor(() => expect(step('invoice')).toHaveTextContent('1 item ready'));
    await user.click(screen.getByTestId('visit-flow-create-invoice'));
    await waitFor(() =>
      expect(shownLocation(router).pathname).toBe('/organization/acme/invoices/create'),
    );
    expect(shownLocation(router).search).toEqual({
      type: 'clinic',
      patient: TEST_PATIENT_ID,
      appointment: APPOINTMENT_ID,
      from: `patients/${TEST_PATIENT_ID}/timeline?visit=open&appointment=${APPOINTMENT_ID}`,
    });
    // The flow stays behind the drawer.
    expect(router.state.location.pathname).toBe(
      patientFileUrl(TEST_PATIENT_ID, '/timeline'),
    );
  });

  it('opens a custom invoice for the patient, the flow kept behind it', async () => {
    const { user, router } = await openFlow();
    await user.click(await screen.findByTestId('visit-flow-custom-invoice'));
    await waitFor(() =>
      expect(shownLocation(router).search).toEqual({
        type: 'clinic',
        patient: TEST_PATIENT_ID,
        from: `patients/${TEST_PATIENT_ID}/timeline?visit=open&appointment=${APPOINTMENT_ID}`,
      }),
    );
  });

  it('shows the visit’s invoice — masked with the file — and collects what it owes against it', async () => {
    world.treatments = [
      lastSession({
        id: 'trt_today0000000000000000',
        appointmentId: APPOINTMENT_ID,
        isBilled: true,
        packageId: PACKAGE_ID,
      }),
    ];
    const billed = invoiceRecord();
    world.invoices = [
      invoiceRecord({
        id: 'invc_visit0000000000000000',
        seq: 7,
        total: 1533.41,
        paid: 0,
        due: 1533.41,
        status: 'unpaid',
        items: billed.items.map((line) => ({
          ...line,
          treatmentIds: ['trt_today0000000000000000'],
        })),
      }),
    ];
    const { user, router } = await openFlow();
    await waitFor(() => expect(step('invoice')).toHaveAttribute('data-state', 'done'));
    expect(step('invoice')).toHaveTextContent('#7 · ₹ ••••');
    expect(screen.queryByTestId('visit-flow-create-invoice')).not.toBeInTheDocument();
    expect(screen.queryByTestId('visit-flow-custom-invoice')).not.toBeInTheDocument();
    expect(step('collect')).toHaveTextContent('₹ •••• due');
    expect(step('collect')).not.toHaveAttribute('data-state', 'done');

    await user.click(screen.getByTestId('visit-flow-collect'));
    await waitFor(() =>
      expect(shownLocation(router).pathname).toBe('/organization/acme/payments/receive'),
    );
    expect(shownLocation(router).search).toEqual({
      patient: TEST_PATIENT_ID,
      invoice: 'invc_visit0000000000000000',
      from: `patients/${TEST_PATIENT_ID}/timeline?visit=open&appointment=${APPOINTMENT_ID}`,
    });
  });

  /** Two peels at the visit: the first billed on invoice #7, the second not billed yet. */
  function secondTreatmentAfterABill(due: number) {
    world.treatments = [
      lastSession({
        id: 'trt_second000000000000000',
        appointmentId: APPOINTMENT_ID,
        isBilled: false,
        packageId: null,
      }),
      lastSession({
        id: 'trt_today0000000000000000',
        appointmentId: APPOINTMENT_ID,
        isBilled: true,
        packageId: PACKAGE_ID,
      }),
    ];
    world.invoices = [
      invoiceRecord({
        id: 'invc_visit0000000000000000',
        seq: 7,
        due,
        items: invoiceRecord().items.map((line) => ({
          ...line,
          treatmentIds: ['trt_today0000000000000000'],
        })),
      }),
    ];
  }

  it('offers a second treatment for billing after a paid bill, never "Nothing due" (bug 1)', async () => {
    secondTreatmentAfterABill(0);
    const { user, router } = await openFlow();
    await waitFor(() => expect(step('invoice')).toHaveTextContent('1 item ready'));
    expect(step('invoice')).not.toHaveAttribute('data-state', 'done');
    expect(step('collect')).toHaveTextContent('Invoice the visit first');
    expect(step('collect')).not.toHaveTextContent('Nothing due');
    expect(screen.queryByTestId('visit-flow-collect')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('visit-flow-create-invoice'));
    await waitFor(() =>
      expect(shownLocation(router).search).toMatchObject({ appointment: APPOINTMENT_ID }),
    );
  });

  it('still collects an unpaid first bill while a second treatment waits to be billed (bug 1)', async () => {
    secondTreatmentAfterABill(500);
    await openFlow();
    await waitFor(() => expect(step('invoice')).toHaveTextContent('1 item ready'));
    expect(step('collect')).toHaveTextContent('₹ •••• due');
    expect(screen.getByTestId('visit-flow-collect')).toBeInTheDocument();
    expect(screen.getByTestId('visit-flow-create-invoice')).toBeInTheDocument();
  });

  it('has the consultation’s fee ready, opens its bill, and shows it once made (bug 4)', async () => {
    const { user, router, unmount } = await openFlow({
      visit: visitOf({}, 'consultation'),
    });
    await waitFor(() => expect(step('invoice')).toHaveTextContent('1 item ready'));
    await user.click(screen.getByTestId('visit-flow-create-invoice'));
    await waitFor(() =>
      expect(shownLocation(router).search).toMatchObject({
        type: 'consultation',
        appointment: APPOINTMENT_ID,
      }),
    );
    expect(notifyMock.info).not.toHaveBeenCalled();
    unmount();
    resetPatientFile();
    world.invoices = [
      invoiceRecord({ seq: 7, type: 'consultation', date: APPOINTMENT_TODAY, due: 200 }),
    ];
    await openFlow({ visit: visitOf({}, 'consultation') });
    await waitFor(() => expect(step('invoice')).toHaveTextContent('#7'));
    expect(step('invoice')).toHaveAttribute('data-state', 'done');
    expect(step('collect')).toHaveTextContent('₹ •••• due');
    expect(screen.queryByTestId('visit-flow-create-invoice')).not.toBeInTheDocument();
  });

  it('says the invoices could not be read, never that nothing is to bill', async () => {
    vi.mocked(listInvoices).mockRejectedValue(new TypeError('Failed to fetch'));
    world.treatments = [
      lastSession({
        appointmentId: APPOINTMENT_ID,
        isBilled: true,
        packageId: PACKAGE_ID,
      }),
    ];
    await openFlow();
    await waitFor(() =>
      expect(screen.getByTestId('visit-flow-retry-invoice')).toBeInTheDocument(),
    );
    expect(step('invoice')).toHaveTextContent('Could not load data.');
    expect(step('invoice')).not.toHaveTextContent('nothing to bill');
    expect(screen.queryByTestId('visit-flow-create-invoice')).not.toBeInTheDocument();
  });

  it('records no repeat while the purchases cannot be read (bug 5)', async () => {
    world.notes = [
      checkNote('pcn_consent', 'Consent signed'),
      checkNote('pcn_photos', 'Before photos taken'),
      checkNote('pcn_allergies', 'Allergies & medicines checked'),
    ];
    const { user } = await openFlow();
    await waitFor(() => expect(step('checks')).toHaveAttribute('data-state', 'done'));
    vi.mocked(listPatientBoughtOfferings).mockRejectedValueOnce(
      new TypeError('Failed to fetch'),
    );
    await user.click(screen.getByTestId('visit-flow-repeat'));
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    expect(createTreatment).not.toHaveBeenCalled();
  });

  it('asks the desk to pick the fee when the price list has several (bug 4)', async () => {
    world.offerings = [CONSULTATION, { ...CONSULTATION, id: 'off_consultsecond0000000' }];
    const { user, router } = await openFlow({ visit: visitOf({}, 'consultation') });
    await waitFor(() =>
      expect(step('invoice')).toHaveTextContent('Add the consultation fee to the bill'),
    );
    await user.click(screen.getByTestId('visit-flow-create-invoice'));
    await waitFor(() =>
      expect(shownLocation(router).search).toMatchObject({ type: 'consultation' }),
    );
  });

  it('names a treatment off the price list, and opens a bill for it (bug 3)', async () => {
    world.treatments = [
      lastSession({
        id: 'trt_free00000000000000000',
        appointmentId: APPOINTMENT_ID,
        name: 'Home facial',
        offeringId: null,
        isBilled: null,
      }),
    ];
    const { user, router } = await openFlow();
    await waitFor(() =>
      expect(step('invoice')).toHaveTextContent(
        'Home facial is not on the price list – add it to the bill',
      ),
    );
    expect(step('collect')).toHaveTextContent('Invoice the visit first');
    await user.click(screen.getByTestId('visit-flow-create-invoice'));
    await waitFor(() =>
      expect(shownLocation(router).pathname).toBe('/organization/acme/invoices/create'),
    );
    expect(shownLocation(router).search).not.toHaveProperty('appointment');
  });

  /** A bought offering of the last session's treatment. */
  const bought = (overrides: Partial<PatientPackageRow>): PatientPackageRow => ({
    id: PACKAGE_ID,
    offeringId: 'off_lhr00000000000000000',
    name: 'Laser hair reduction',
    sessionsTotal: 4,
    sessionsUsed: 0,
    sessionsLeft: 4,
    status: 'active',
    validUntil: null,
    invoiceId: 'invc_ahead000000000000000',
    createdAt: '2026-09-01T05:00:00.000Z',
    updatedAt: '2026-09-01T05:00:00.000Z',
    ...overrides,
  });

  it('repeats on the renewed package once the last one is used up (bug 5)', async () => {
    world.notes = [
      checkNote('pcn_consent', 'Consent signed'),
      checkNote('pcn_photos', 'Before photos taken'),
      checkNote('pcn_allergies', 'Allergies & medicines checked'),
    ];
    world.treatments = [lastSession({ packageId: PACKAGE_ID, isBilled: true })];
    world.packages = [
      bought({ id: 'poff_renewed00000000000000' }),
      bought({ sessionsUsed: 4, sessionsLeft: 0, status: 'used_up' }),
    ];
    const { user } = await openFlow();
    await waitFor(() =>
      expect(step('treatment')).toHaveTextContent(
        'Uses 1 session of Laser hair reduction',
      ),
    );
    await waitFor(() => expect(step('checks')).toHaveAttribute('data-state', 'done'));
    await user.click(screen.getByTestId('visit-flow-repeat'));
    await waitFor(() =>
      expect(vi.mocked(createTreatment).mock.calls[0]?.[0].input.packageId).toBe(
        'poff_renewed00000000000000',
      ),
    );
  });

  it('says a treatment billed ahead needs no bill, and what that bill still owes (bugs 1, 2)', async () => {
    world.packages = [
      bought({ sessionsTotal: 1, sessionsUsed: 1, sessionsLeft: 0, status: 'used_up' }),
    ];
    world.treatments = [
      lastSession({
        appointmentId: APPOINTMENT_ID,
        isBilled: true,
        packageId: PACKAGE_ID,
      }),
    ];
    world.openInvoices = [
      invoiceRecord({ id: 'invc_ahead000000000000000', due: 300 }),
      invoiceRecord({ id: 'invc_unrelated0000000000', due: 90 }),
    ];
    const { user, router } = await openFlow();
    await waitFor(() =>
      expect(step('invoice')).toHaveTextContent('Billed earlier · nothing to bill'),
    );
    expect(step('collect')).toHaveTextContent('₹ •••• due');
    await user.click(screen.getByTestId('visit-flow-collect'));
    await waitFor(() =>
      expect(shownLocation(router).search).toMatchObject({
        invoice: 'invc_ahead000000000000000',
      }),
    );
  });

  it('is done once the visit’s invoice is paid, and when a package covered every session', async () => {
    world.treatments = [
      lastSession({
        id: 'trt_today0000000000000000',
        appointmentId: APPOINTMENT_ID,
        isBilled: true,
        packageId: PACKAGE_ID,
      }),
    ];
    await openFlow();
    // A package bought before covered it: nothing to bill, nothing to collect.
    await waitFor(() =>
      expect(step('invoice')).toHaveTextContent('Covered by package · nothing to bill'),
    );
    expect(step('invoice')).toHaveAttribute('data-state', 'done');
    expect(step('collect')).toHaveTextContent('Nothing due');
    expect(screen.queryByTestId('visit-flow-collect')).not.toBeInTheDocument();
  });

  it('shows no Invoice or Collect to a member who can’t see Payments — a Therapist', async () => {
    await openFlow({ role: 'therapist' });
    await screen.findByTestId('visit-flow-step-treatment');
    expect(screen.queryByTestId('visit-flow-step-invoice')).not.toBeInTheDocument();
    expect(screen.queryByTestId('visit-flow-step-collect')).not.toBeInTheDocument();
    expect(listInvoices).not.toHaveBeenCalled();
  });

  it('leaves a member who only treats the treatment — the checks read-only, no Pause or Complete', async () => {
    world.notes = [checkNote('pcn_consent', 'Consent signed')];
    await openFlow({
      codes: [
        'organization:read',
        'patient:read',
        'patient:clinical_record:read',
        'patient_treatment:read',
        'patient_treatment:create',
        'appointment:read',
      ],
    });
    await waitFor(() =>
      expect(screen.getByTestId('visit-flow-check-consent')).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    );
    expect(screen.getByTestId('visit-flow-check-photos')).toBeDisabled();
    expect(screen.queryByTestId('visit-flow-pause')).not.toBeInTheDocument();
    expect(screen.queryByTestId('visit-flow-complete')).not.toBeInTheDocument();
    expect(screen.queryByTestId('visit-flow-kit')).not.toBeInTheDocument();
    expect(await screen.findByTestId('visit-flow-new-treatment')).toBeInTheDocument();
  });

  it('shows no checks to a member who can’t read the clinical record — and holds nothing on them', async () => {
    const { user } = await openFlow({
      viewable: PATIENT_FILE_SECTIONS.filter((section) => section !== 'overview'),
    });
    expect(screen.queryByTestId('visit-flow-step-checks')).not.toBeInTheDocument();
    expect(fetchVisitCheckNotes).not.toHaveBeenCalled();
    await user.click(await screen.findByTestId('visit-flow-repeat'));
    await waitFor(() => expect(createTreatment).toHaveBeenCalledTimes(1));
    expect(notifyMock.info).not.toHaveBeenCalled();
  });

  it('says a check read failed, in place, and reads again on Retry', async () => {
    world.failNotes = true;
    const { user } = await openFlow();
    await waitFor(() => expect(step('checks')).toHaveTextContent('Could not load data.'));
    world.failNotes = false;
    await user.click(screen.getByTestId('visit-flow-retry-checks'));
    await waitFor(() => expect(step('checks')).toHaveTextContent('3 checks left'));
  });
});

describe('VisitFlow — the package words (bug 163; VC14)', () => {
  /** Today's session at the visit, spending the purchase `PACKAGE_ID`. */
  const todaysSession = () =>
    lastSession({
      id: 'trt_today0000000000000000',
      appointmentId: APPOINTMENT_ID,
      packageId: PACKAGE_ID,
      isBilled: true,
    });

  it('says only "Visit completed" for a single billed treatment, with no package pill', async () => {
    world.treatments = [todaysSession()];
    world.packages = [purchase()];
    const { user } = await openFlow();
    await waitFor(() => expect(step('treatment')).toHaveAttribute('data-state', 'done'));
    expect(step('treatment')).not.toHaveTextContent('Uses 1 session of');
    await user.click(await screen.findByTestId('visit-flow-complete'));
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Visit completed'),
    );
  });

  it('still says a package session was used when the visit spent the last of a package', async () => {
    world.treatments = [todaysSession()];
    world.packages = [purchase({ sessionsTotal: 4, sessionsUsed: 4 })];
    const { user } = await openFlow();
    await waitFor(() =>
      expect(step('treatment')).toHaveTextContent(
        'Uses 1 session of Laser hair reduction',
      ),
    );
    await user.click(await screen.findByTestId('visit-flow-complete'));
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith(
        'Visit completed · 1 package session used',
      ),
    );
  });
});

describe('VisitFlow — reads what another computer wrote (bug 159; VC13)', () => {
  /** The peel the doctor records at the visit on another computer. */
  const peel = (overrides: Partial<TreatmentRecord> = {}) =>
    lastSession({
      id: 'trt_peel0000000000000000',
      appointmentId: APPOINTMENT_ID,
      name: 'Chemical peel',
      ...overrides,
    });
  /** The bill a colleague made for the peel. */
  const colleaguesBill = () =>
    invoiceRecord({
      id: 'invc_colleague00000000000',
      seq: 9,
      due: 500,
      items: invoiceRecord().items.map((line) => ({
        ...line,
        treatmentIds: ['trt_peel0000000000000000'],
      })),
    });

  it('shows a treatment recorded elsewhere within a poll, the step never blanking', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(APPOINTMENT_NOW);
    await openFlow();
    await waitFor(() => expect(step('invoice')).toHaveTextContent('Nothing to bill yet'));
    world.treatments = [peel(), lastSession()];

    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS));
    await waitFor(() => expect(step('invoice')).toHaveTextContent('1 item ready'));
    expect(screen.getByTestId('visit-flow-step-treatment')).toBeInTheDocument();
  });

  it('reads the sessions again on "Create invoice from visit" before saying there is nothing', async () => {
    const { user, router } = await openFlow();
    await waitFor(() => expect(step('invoice')).toHaveTextContent('Nothing to bill yet'));
    world.treatments = [peel(), lastSession()];
    const reads = vi.mocked(listPatientTreatments).mock.calls.length;

    await user.click(screen.getByTestId('visit-flow-create-invoice'));
    await waitFor(() =>
      expect(shownLocation(router).search).toMatchObject({ appointment: APPOINTMENT_ID }),
    );
    expect(notifyMock.info).not.toHaveBeenCalled();
    // The flow read them itself, before the drawer (which reads its own) opened.
    expect(vi.mocked(listPatientTreatments).mock.calls.length).toBeGreaterThan(reads);
  });

  it('reads once on a double tap of "Create invoice from visit"', async () => {
    const { user } = await openFlow();
    await waitFor(() => expect(step('invoice')).toHaveTextContent('Nothing to bill yet'));
    const reads = vi.mocked(listPatientTreatments).mock.calls.length;
    await user.dblClick(screen.getByTestId('visit-flow-create-invoice'));
    await waitFor(() => expect(notifyMock.info).toHaveBeenCalledWith('Nothing to bill'));
    expect(notifyMock.info).toHaveBeenCalledTimes(1);
    expect(vi.mocked(listPatientTreatments).mock.calls).toHaveLength(reads + 1);
  });

  it('shows the bill a colleague made meanwhile and offers no second one', async () => {
    world.treatments = [peel({ isBilled: false }), lastSession()];
    const { user, router } = await openFlow();
    await waitFor(() => expect(step('invoice')).toHaveTextContent('1 item ready'));
    world.treatments = [peel({ isBilled: true }), lastSession()];
    world.invoices = [colleaguesBill()];

    await user.click(screen.getByTestId('visit-flow-create-invoice'));
    await waitFor(() => expect(step('invoice')).toHaveTextContent('#9'));
    expect(step('invoice')).toHaveAttribute('data-state', 'done');
    expect(screen.queryByTestId('visit-flow-create-invoice')).not.toBeInTheDocument();
    expect(shownLocation(router).pathname).not.toBe('/organization/acme/invoices/create');
    expect(notifyMock.info).not.toHaveBeenCalled();
  });

  it('reads the invoices before "Nothing to bill" when a billed session has no bill in the list yet', async () => {
    // Billed at another desk before this page's invoice read caught up.
    world.treatments = [peel({ isBilled: true }), lastSession()];
    const { user } = await openFlow();
    await waitFor(() => expect(step('invoice')).toBeInTheDocument());
    world.invoices = [colleaguesBill()];

    await user.click(await screen.findByTestId('visit-flow-create-invoice'));
    await waitFor(() => expect(step('invoice')).toHaveTextContent('#9'));
    expect(notifyMock.info).not.toHaveBeenCalled();
  });

  it('still says "Nothing to bill" when there is truly nothing', async () => {
    const { user } = await openFlow();
    await waitFor(() => expect(step('invoice')).toHaveTextContent('Nothing to bill yet'));
    await user.click(screen.getByTestId('visit-flow-create-invoice'));
    await waitFor(() => expect(notifyMock.info).toHaveBeenCalledWith('Nothing to bill'));
  });
});

describe('VisitFlow — a paid visit moves on (bug 189; D102, VC10, VC11)', () => {
  /** Priya's visit at Checkout, its peel on invoice #7 with `due` left to pay. */
  function billedAtCheckout(due: number) {
    world.treatments = [
      lastSession({
        id: 'trt_today0000000000000000',
        appointmentId: APPOINTMENT_ID,
        isBilled: true,
      }),
    ];
    world.invoices = [
      invoiceRecord({
        id: 'invc_visit0000000000000000',
        seq: 7,
        due,
        items: invoiceRecord().items.map((line) => ({
          ...line,
          treatmentIds: ['trt_today0000000000000000'],
        })),
      }),
    ];
    return visitOf({ stage: 'checkout' });
  }

  it('sends a visit paid in full with an Rx to fill to the Pharmacy lane, once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(APPOINTMENT_NOW);
    world.rxToFill = true;
    await openFlow({ visit: billedAtCheckout(0) });
    await waitFor(() =>
      expect(moveFloorStage).toHaveBeenCalledWith(
        expect.objectContaining({ appointmentId: APPOINTMENT_ID, stage: 'pharmacy' }),
      ),
    );
    // The bill seen unpaid and paid again (a second trigger) moves nothing more.
    world.invoices = world.invoices.map((invoice) => ({ ...invoice, due: 100 }));
    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS));
    world.invoices = world.invoices.map((invoice) => ({ ...invoice, due: 0 }));
    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS));
    expect(moveFloorStage).toHaveBeenCalledTimes(1);
    expect(moveAppointment).not.toHaveBeenCalled();
  });

  it('completes a visit paid in full with nothing to fill — also when the page opens after the payment', async () => {
    await openFlow({ visit: billedAtCheckout(0) });
    await waitFor(() =>
      expect(moveAppointment).toHaveBeenCalledWith(
        expect.objectContaining({ appointmentId: APPOINTMENT_ID, route: 'complete' }),
      ),
    );
    expect(fetchVisit).toHaveBeenCalledWith({
      appointmentId: APPOINTMENT_ID,
      contactId: TEST_CONTACT_ID,
    });
    expect(moveFloorStage).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Visit completed'),
    );
  });

  it('keeps a part-paid visit at Checkout', async () => {
    world.rxToFill = true;
    await openFlow({ visit: billedAtCheckout(500) });
    await waitFor(() => expect(step('collect')).toHaveTextContent('₹ •••• due'));
    expect(fetchVisit).not.toHaveBeenCalled();
    expect(moveFloorStage).not.toHaveBeenCalled();
    expect(moveAppointment).not.toHaveBeenCalled();
  });

  it('moves nothing before Checkout, though the bill is paid', async () => {
    const atDoctor = { ...billedAtCheckout(0), stage: 'with_doctor' as const };
    await openFlow({ visit: atDoctor });
    await waitFor(() => expect(step('invoice')).toHaveAttribute('data-state', 'done'));
    expect(moveFloorStage).not.toHaveBeenCalled();
    expect(moveAppointment).not.toHaveBeenCalled();
  });

  it('takes a 409 (moved at another desk first) as done and reads the visit again', async () => {
    world.rxToFill = true;
    let refuse: ((error: unknown) => void) | undefined;
    vi.mocked(moveFloorStage).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    await openFlow({ visit: billedAtCheckout(0) });
    await waitFor(() => expect(moveFloorStage).toHaveBeenCalledTimes(1));
    const reads = vi.mocked(fetchOpenVisit).mock.calls.length;
    await act(async () =>
      refuse?.(
        new HttpError('Conflict', 409, '/app/appointments/stage', 'POST', {
          error: { reason: 'transition_not_allowed' },
        }),
      ),
    );
    await waitFor(() =>
      expect(vi.mocked(fetchOpenVisit).mock.calls.length).toBeGreaterThan(reads),
    );
    expect(notifyMock.error).not.toHaveBeenCalled();
    expect(moveFloorStage).toHaveBeenCalledTimes(1);
  });

  it('tries again on the next poll after a failed move, and moves once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(APPOINTMENT_NOW);
    world.rxToFill = true;
    vi.mocked(moveFloorStage).mockRejectedValueOnce(
      new HttpError('Server error', 500, '/app/appointments/stage', 'POST', {}),
    );
    await openFlow({ visit: billedAtCheckout(0) });
    // The first try fails (said once); a later answer of the reads is another try.
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalledTimes(1));

    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS));
    await waitFor(() => expect(moveFloorStage).toHaveBeenCalledTimes(2));
    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS));
    expect(moveFloorStage).toHaveBeenCalledTimes(2);
    expect(notifyMock.error).toHaveBeenCalledTimes(1);
  });

  it('asks again on the next poll when the visit read did not say, then moves', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(APPOINTMENT_NOW);
    world.rxToFill = undefined;
    await openFlow({ visit: billedAtCheckout(0) });
    // The clock also runs with real time, so a busy machine can fit in a second poll here: what
    // matters is that no read without an answer moves the visit, however many there were.
    await waitFor(() => expect(fetchVisit).toHaveBeenCalled());
    expect(moveFloorStage).not.toHaveBeenCalled();
    const readsBefore = vi.mocked(fetchVisit).mock.calls.length;
    world.rxToFill = true;

    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS));
    await waitFor(() => expect(moveFloorStage).toHaveBeenCalledTimes(1));
    expect(vi.mocked(fetchVisit).mock.calls.length).toBeGreaterThan(readsBefore);
  });

  it('stops for the visit on a refusal (403) — no retry on later polls, said once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(APPOINTMENT_NOW);
    world.rxToFill = true;
    vi.mocked(moveFloorStage).mockRejectedValue(
      new HttpError('Forbidden', 403, '/app/appointments/stage', 'POST', {}),
    );
    await openFlow({ visit: billedAtCheckout(0) });
    await waitFor(() => expect(moveFloorStage).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalledTimes(1));
    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS));
    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS));
    expect(moveFloorStage).toHaveBeenCalledTimes(1);
    expect(notifyMock.error).toHaveBeenCalledTimes(1);
    vi.mocked(moveFloorStage).mockReset();
    vi.mocked(moveFloorStage).mockResolvedValue(undefined);
  });

  it('holds the move while a drawer is open over the flow, and moves once it closes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(APPOINTMENT_NOW);
    world.rxToFill = true;
    const { user, router } = await openFlow({ visit: billedAtCheckout(500) });
    await user.click(await screen.findByTestId('visit-flow-collect'));
    await waitFor(() => expect(router.state.location.search).toHaveProperty('dialog'));
    // Paid in full at another desk while the drawer is open here.
    world.invoices = world.invoices.map((invoice) => ({ ...invoice, due: 0 }));
    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS));
    await waitFor(() => expect(step('collect')).toHaveTextContent('Nothing due'));
    expect(moveFloorStage).not.toHaveBeenCalled();
    expect(moveAppointment).not.toHaveBeenCalled();

    await act(() =>
      router.navigate({
        to: router.state.location.pathname,
        search: ({ dialog: _dialog, ...rest }: Record<string, unknown>) => rest,
      }),
    );
    await waitFor(() => expect(moveFloorStage).toHaveBeenCalledTimes(1));
    await act(() => vi.advanceTimersByTimeAsync(TODAY_REFETCH_MS));
    expect(moveFloorStage).toHaveBeenCalledTimes(1);
  });

  it('moves the visit for the Front desk, who cannot read prescriptions (VC20)', async () => {
    world.rxToFill = true;
    await openFlow({
      role: 'front_desk',
      visit: billedAtCheckout(0),
      viewable: PATIENT_FILE_SECTIONS.filter((section) => section !== 'prescriptions'),
    });
    await waitFor(() =>
      expect(moveFloorStage).toHaveBeenCalledWith(
        expect.objectContaining({ appointmentId: APPOINTMENT_ID, stage: 'pharmacy' }),
      ),
    );
    expect(moveAppointment).not.toHaveBeenCalled();
  });

  it('moves nothing when the visit read does not say whether an Rx is to fill — never a guess', async () => {
    world.rxToFill = undefined;
    await openFlow({ visit: billedAtCheckout(0) });
    await waitFor(() => expect(fetchVisit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(step('invoice')).toHaveAttribute('data-state', 'done'));
    expect(moveFloorStage).not.toHaveBeenCalled();
    expect(moveAppointment).not.toHaveBeenCalled();
  });

  it('decides from the visit as it is now — moved to Pharmacy at another desk, nothing more', async () => {
    world.rxToFill = false;
    const visit = billedAtCheckout(0);
    vi.mocked(fetchVisit).mockResolvedValueOnce({
      ...visit,
      stage: 'pharmacy',
      prescriptionToFill: true,
    });
    await openFlow({ visit });
    await waitFor(() => expect(fetchVisit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(step('invoice')).toHaveAttribute('data-state', 'done'));
    expect(moveFloorStage).not.toHaveBeenCalled();
    expect(moveAppointment).not.toHaveBeenCalled();
  });
});

describe('VisitFlow — on the visit it names (bug 187)', () => {
  it('names the visit — its service and time', async () => {
    await openFlow();
    expect(screen.getByTestId('visit-flow')).toHaveTextContent(/Consultation · 10:30/);
  });
});
