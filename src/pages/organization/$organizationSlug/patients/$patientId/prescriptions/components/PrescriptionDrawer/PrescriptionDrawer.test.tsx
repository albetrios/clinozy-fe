import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addCivilDays, appToday } from '@/shared/api/app/app-time.ts';
import { fetchPersonAppointments } from '@/shared/api/app/appointments-api.ts';
import { fetchMedicine } from '@/shared/api/app/medicines-api.ts';
import {
  allergyItemsOf,
  type PatientAllergies,
} from '@/shared/api/app/patient-allergies.ts';
import type { PatientRecord } from '@/shared/api/app/patients-contracts.ts';
import {
  prescriptionKitWire,
  toPrescriptionKit,
} from '@/shared/api/app/prescriptions-contracts.ts';
import type { PrescriptionPrintProps } from '@/shared/components/PrintTemplate/index.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { RX_FOLLOW_UP_WAIT_MS } from '@/shared/hooks/usePrescriptions/index.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { appointmentRow, DOCTOR_NISHA } from '@/tests/utils/appointment-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { fsi } from '@/tests/utils/bidi-marks.ts';
import {
  patientFile,
  patientRecord,
  TEST_CONTACT_ID,
  TEST_PATIENT_ID,
} from '@/tests/utils/patient-doubles.ts';
import { shownLocation } from '@/tests/utils/shown-location.ts';

import {
  prescriptionLine,
  prescriptionRecord,
  resetRxWorld,
  rxServerApi,
  rxWorld,
  TEST_PRESCRIPTION_ID,
} from '../../__tests__/integration/prescription-doubles.ts';
import {
  type PrescriptionsMember,
  prescriptionsUrl,
  renderPrescriptions,
  resetPrescriptionsMember,
} from '../../__tests__/integration/prescriptions-test-router.tsx';
import { PrescriptionDrawer } from './PrescriptionDrawer.tsx';

const viewport = vi.hoisted(() => ({ tier: 'desktop' as ViewportTier }));
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => viewport.tier,
  readViewportTier: () => viewport.tier,
}));

/** The medicines table's measured width: 0 (not measured yet) keeps Days a column. */
const tableWidth = vi.hoisted(() => ({ value: 0 }));
vi.mock('@/shared/hooks/useElementWidth/index.ts', () => ({
  useElementWidth: () => [() => undefined, tableWidth.value] as const,
}));

const { notifyMock, printMock, updateAllergies, readAllergies } = vi.hoisted(() => ({
  readAllergies: vi.fn(),
  updateAllergies: vi.fn(),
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
/**
 * The person's bookings the server holds — a prescription's follow-up (bug 190); `held` holds the
 * answer back (a slow read, or one that never comes).
 */
const bookings = vi.hoisted(() => ({
  rows: [] as unknown[],
  held: null as Promise<void> | null,
}));
vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPersonAppointments: vi.fn(async () => {
    if (bookings.held) await bookings.held;
    return bookings.rows;
  }),
}));
vi.mock('@/shared/api/app/prescriptions-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...(await import('../../__tests__/integration/prescription-doubles.ts')).rxServerApi,
}));
vi.mock('@/shared/api/app/patients-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  updatePatientAllergies: updateAllergies,
  fetchPatientAllergies: readAllergies,
}));
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => {
  const { DOCTOR_ARJUN, DOCTOR_NISHA: NISHA } =
    await import('@/tests/utils/appointment-doubles.ts');
  return {
    ...(await importOriginal<object>()),
    fetchTeamDirectory: vi.fn(async () => [NISHA, DOCTOR_ARJUN]),
    // The roles the team doubles hold (Doctor): who may be a record's doctor.
    fetchRoleDirectory: (await import('@/tests/utils/app-shell-doubles.ts'))
      .fixtureRoleDirectory,
  };
});
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(async () => 'mem_nisha0000000000000000'),
}));

const url = prescriptionsUrl;
/** A member who writes drafts and approves none. */
const DRAFTER: PrescriptionsMember = {
  codes: ['patient_prescription:read', 'patient_prescription:create'],
};
const HAIR_FALL = {
  id: 'rxk_hairfall00000000000000',
  name: 'Hair fall kit',
  items: [
    prescriptionLine(),
    prescriptionLine({
      medicineName: 'Clonix-B Lotion',
      doseNight: 0,
      meal: null,
      timing: 'morning_night',
      bodyPart: 'scalp',
      qty: 1,
    }),
  ],
};

async function openNew(member: PrescriptionsMember = { role: 'admin' }) {
  const user = userEvent.setup();
  const view = renderPrescriptions(url('/create'), { member });
  const drawer = await screen.findByTestId('rx-drawer');
  return { ...view, user, drawer };
}

async function openEdit(member: PrescriptionsMember = { role: 'admin' }) {
  const user = userEvent.setup();
  const view = renderPrescriptions(url(`/${TEST_PRESCRIPTION_ID}/edit`), { member });
  const drawer = await screen.findByTestId('rx-drawer');
  return { ...view, user, drawer };
}

/** The status of the prescription on the sheet `printDocument` was last handed. */
const printedStatus = () => {
  const [sheet] = (printMock.mock.lastCall ?? []) as unknown as [
    ReactElement<PrescriptionPrintProps>?,
  ];
  return sheet?.props.prescription.status;
};
/** The newest prescription the stand-in server holds. */
const written = () => rxWorld.prescriptions.at(-1);

beforeEach(() => {
  viewport.tier = 'desktop';
  tableWidth.value = 0;
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  printMock.mockClear();
  updateAllergies.mockReset();
  readAllergies.mockReset();
  // No answer unless a test gives one: the save goes on with the list on screen
  readAllergies.mockRejectedValue(new TypeError('Failed to fetch'));
  updateAllergies.mockImplementation(
    async ({
      record,
      allergies,
    }: {
      record: PatientRecord;
      allergies: PatientAllergies;
    }) => ({
      ...record,
      allergies: [...allergyItemsOf(allergies)],
      hasNoKnownAllergies: allergies.state === 'noneKnown',
      updatedAt: new Date(Date.parse(record.updatedAt) + 60_000).toISOString(),
    }),
  );
  for (const fn of Object.values(rxServerApi)) fn.mockClear();
  vi.mocked(fetchMedicine).mockClear();
  bookings.rows = [];
  bookings.held = null;
  resetRxWorld({ prescriptions: [prescriptionRecord()], kits: [HAIR_FALL] });
});
afterEach(() => resetPrescriptionsMember());

describe('Prescription drawer (KICKOFF §6.6; S:35, 37; Q19)', () => {
  it('heads a new prescription with the patient, the count, Draft and the member’s kits', async () => {
    const { drawer, baseElement } = await openNew();
    expect(within(drawer).getByTestId('rx-drawer-title')).toHaveTextContent(
      'New prescription',
    );
    expect(drawer).toHaveTextContent(`${fsi('Priya Shah')} · ${fsi('#3508')}`);
    const badges = within(drawer).getByTestId('rx-drawer-badges');
    expect(badges).toHaveTextContent('0 medicines');
    expect(
      within(within(drawer).getByTestId('rx-drawer-quick-fill'))
        .getAllByRole('button')
        .map((chip) => chip.textContent),
    ).toEqual(['Repeat last Rx #500', 'Hair fall kit']);
    expect(rxServerApi.listPrescriptionKits).toHaveBeenCalled();
    expect(await axeForDialog(baseElement)).toHaveNoViolations();
  });

  it('asks for a medicine before it saves', async () => {
    const { user, drawer } = await openNew();
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    expect(notifyMock.warning).toHaveBeenCalledWith('Add a medicine');
    expect(within(drawer).getByTestId('rx-drawer-step-medicines')).toHaveAttribute(
      'data-status',
      'open',
    );
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
  });

  it('writes and approves for an approver — the kit’s lines, “Prescription #501 approved”', async () => {
    const { user, drawer, router } = await openNew();
    await user.click(
      within(drawer).getByTestId(`rx-drawer-quick-fill-kit-${HAIR_FALL.id}`),
    );
    expect(within(drawer).getByTestId('rx-drawer-badges')).toHaveTextContent(
      '2 medicines',
    );
    const save = within(drawer).getByTestId('rx-drawer-save');
    expect(save).toHaveTextContent('Save & approve');
    await user.click(save);
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Prescription #501 approved'),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(url('')));
    const create = rxServerApi.createPrescription.mock.lastCall?.[0];
    expect(create).toMatchObject({
      patientId: TEST_PATIENT_ID,
      appointmentId: null,
      fields: { doctorId: DOCTOR_NISHA.id, advice: null },
    });
    expect(create?.fields.items.map((item) => item.medicineName)).toEqual([
      'Flubolt 400',
      'Clonix-B Lotion',
    ]);
    expect(create?.fields.items[1]).toMatchObject({
      timing: 'morning_night',
      bodyPart: 'scalp',
    });
    expect(rxServerApi.approvePrescription).toHaveBeenCalledWith({
      patientId: TEST_PATIENT_ID,
      prescriptionId: written()?.id,
      idempotencyKey: `${create?.idempotencyKey}:approve`,
    });
    expect(written()?.status).toBe('approved');
  });

  it('saves a draft for a member who does not approve — no “Save & sell”', async () => {
    const { user, drawer } = await openNew(DRAFTER);
    await user.click(
      within(drawer).getByTestId(`rx-drawer-quick-fill-kit-${HAIR_FALL.id}`),
    );
    const save = within(drawer).getByTestId('rx-drawer-save');
    expect(save).toHaveTextContent('Save prescription');
    expect(
      within(drawer).queryByTestId('rx-drawer-save-and-add'),
    ).not.toBeInTheDocument();
    await user.click(save);
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Prescription saved'),
    );
    expect(rxServerApi.approvePrescription).not.toHaveBeenCalled();
    expect(written()?.status).toBe('draft');
  });

  it('approves and hands the prescription to a new medical sale (Save & sell)', async () => {
    const { user, drawer, router } = await openNew();
    await user.click(within(drawer).getByTestId('rx-drawer-quick-fill-repeat'));
    await user.click(within(drawer).getByTestId('rx-drawer-save-and-add'));
    await waitFor(() =>
      expect(shownLocation(router).pathname).toBe(
        '/organization/acme/medical/sales/create',
      ),
    );
    expect(written()?.status).toBe('approved');
    expect(shownLocation(router).search).toEqual({
      prescription: written()?.id,
      customer: TEST_PATIENT_ID,
      from: `patients/${TEST_PATIENT_ID}/prescriptions`,
    });
  });

  it('adds a medicine of the store from the quick line with its shorthand and stock', async () => {
    rxWorld.medicines = [
      {
        id: 'med_glycolac000000000000',
        name: 'Glycolac Cream',
        composition: null,
        stock: 4,
      },
    ];
    const { user, drawer } = await openNew();
    // A new prescription opens on Medicines (feat-prescription-composer D9).
    const line = await within(drawer).findByRole('combobox', { name: 'Quick add' });
    await user.type(line, 'glyco 1-0-1 af 10d');
    // A cream is not counted by the day: no total beside its days (43).
    expect(within(drawer).queryByText('×20')).toBeNull();
    expect(await screen.findByText(/4 in stock/)).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(notifyMock.success).toHaveBeenCalledWith('Glycolac Cream added');
    const row = within(drawer).getAllByTestId('rx-items-row')[0] as HTMLElement;
    expect(within(row).getByTestId('rx-items-qty')).toHaveValue('1');
    expect(within(row).getByTestId('rx-items-dose-night')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('writes one tube for a gel typed with its days, and counts a tablet (43)', async () => {
    const { user, drawer } = await openNew();
    const line = await within(drawer).findByRole('combobox', { name: 'Quick add' });
    await user.type(line, 'clindac gel hs 30d{Enter}');
    await user.type(line, 'dolo 1-0-1 5d{Enter}');
    await user.type(line, 'clobet cream hs x2 30d{Enter}');
    const quantities = within(drawer)
      .getAllByTestId('rx-items-qty')
      .map((box) => (box as HTMLInputElement).value);
    expect(quantities).toEqual(['1', '10', '2']);
    expect(within(drawer).getAllByTestId('rx-items-days-30')[0]).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('names a refused note at its medicine, in plain words, until it is changed (50)', async () => {
    rxServerApi.createPrescription.mockRejectedValueOnce(
      new HttpError('Invalid', 400, '/app/patients/…/prescriptions', 'POST', {
        error: {
          type: 'validation_error',
          errors: [
            {
              field: 'body.items/0/remarks',
              message: 'Too big: expected string to have <=200 characters',
            },
          ],
        },
      }),
    );
    const { user, drawer } = await openNew();
    const line = await within(drawer).findByRole('combobox', { name: 'Quick add' });
    await user.type(line, 'doxy bd 7d{Enter}');
    await user.click(within(drawer).getByTestId('rx-drawer-save'));

    const refused = await within(drawer).findByTestId('rx-items-refused');
    expect(refused).toHaveTextContent('Doxy');
    expect(refused).toHaveTextContent('Note was not accepted');
    await user.click(within(drawer).getByTestId('rx-items-directions-more'));
    await user.type(screen.getByTestId('rx-items-remarks'), 'w');
    expect(within(drawer).queryByTestId('rx-items-refused')).toBeNull();
  });

  it('repeats a course an older note kept in Hindi: 7 is lit, and 10 replaces it (48)', async () => {
    // As the server answers a line written before days had a field of their own.
    const kit = toPrescriptionKit(
      prescriptionKitWire.parse({
        id: 'rxk_older',
        name: 'Older',
        items: [
          { medicine_name: 'Doxy 100', dose_morning: 1, dose_night: 1, remarks: '7 दिन' },
        ],
      }),
    );
    rxWorld.prescriptions = [prescriptionRecord({ items: kit.items })];
    const { user, drawer } = await openNew();
    await user.click(within(drawer).getByTestId('rx-drawer-quick-fill-repeat'));
    const row = within(drawer).getAllByTestId('rx-items-row')[0] as HTMLElement;
    expect(within(row).getByTestId('rx-items-days-7')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(row).queryByTestId('rx-items-note-line')).toBeNull();
    await user.click(within(row).getByTestId('rx-items-days-10'));
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
    expect(
      rxServerApi.createPrescription.mock.lastCall?.[0].fields.items[0],
    ).toMatchObject({ days: 10, remarks: null });
  });

  describe('Quick fill adds to what is typed (bug 64)', () => {
    /** The last Rx: Flubolt 400 (also in the kit) and Levocet 5, "Avoid sun". */
    const LAST = prescriptionRecord({
      status: 'approved',
      items: [prescriptionLine(), prescriptionLine({ medicineName: 'Levocet 5' })],
    });
    const chip = (drawer: HTMLElement, id: string) =>
      within(drawer).getByTestId(`rx-drawer-quick-fill-${id}`);
    const KIT = `kit-${HAIR_FALL.id}`;

    async function typeMedicines(
      user: ReturnType<typeof userEvent.setup>,
      ...names: string[]
    ) {
      const line = await screen.findByRole('combobox', { name: 'Quick add' });
      for (const name of names) await user.type(line, `${name} 1-0-1 5d{Enter}`);
    }
    /** What a save sends: the medicines and the advice. */
    async function savedFields(
      user: ReturnType<typeof userEvent.setup>,
      drawer: HTMLElement,
    ) {
      await user.click(within(drawer).getByTestId('rx-drawer-save'));
      await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
      const fields = rxServerApi.createPrescription.mock.lastCall?.[0].fields;
      return {
        names: fields?.items.map((item) => item.medicineName),
        advice: fields?.advice,
      };
    }
    async function typeAdvice(
      user: ReturnType<typeof userEvent.setup>,
      drawer: HTMLElement,
      text: string,
    ) {
      await user.click(within(drawer).getByTestId('rx-drawer-step-notes-trigger'));
      await user.type(within(drawer).getByTestId('rx-drawer-advice'), text);
    }

    beforeEach(() => {
      rxWorld.prescriptions = [LAST];
    });

    it('keeps three typed medicines and the advice, and adds the old ones after them', async () => {
      const { user, drawer } = await openNew();
      await typeMedicines(user, 'Fluconazole', 'Doxy', 'Isotretinoin');
      await typeAdvice(user, drawer, 'No pregnancy');
      notifyMock.success.mockClear();
      await user.click(chip(drawer, 'repeat'));
      expect(notifyMock.success).toHaveBeenCalledExactlyOnceWith('2 medicines added');
      expect(within(drawer).getByTestId('rx-drawer-advice')).toHaveValue('No pregnancy');
      expect(await savedFields(user, drawer)).toEqual({
        names: ['Fluconazole', 'Doxy', 'Isotretinoin', 'Flubolt 400', 'Levocet 5'],
        advice: 'No pregnancy',
      });
    });

    it('keeps them with a kit too, and a typed medicine as it was typed', async () => {
      const { user, drawer } = await openNew();
      await typeMedicines(user, 'Doxy', 'flubolt 400');
      await typeAdvice(user, drawer, 'No pregnancy');
      await user.click(chip(drawer, KIT));
      expect(notifyMock.success).toHaveBeenLastCalledWith(
        `${fsi('Clonix-B Lotion')} added`,
      );
      const { names, advice } = await savedFields(user, drawer);
      expect(names?.map((name) => name.toLowerCase())).toEqual([
        'doxy',
        'flubolt 400',
        'clonix-b lotion',
      ]);
      expect(advice).toBe('No pregnancy');
      const items = rxServerApi.createPrescription.mock.lastCall?.[0].fields.items;
      expect(items?.[1]).toMatchObject({ doseMorning: 1, doseNight: 1, qty: 10 });
    });

    it('fills an empty prescription as before — the lines and the advice', async () => {
      const { user, drawer } = await openNew();
      await user.click(chip(drawer, 'repeat'));
      expect(await savedFields(user, drawer)).toEqual({
        names: ['Flubolt 400', 'Levocet 5'],
        advice: 'Avoid sun',
      });
    });

    it('adds once on a double click, and says the second had nothing new', async () => {
      const { user, drawer } = await openNew();
      await user.dblClick(chip(drawer, 'repeat'));
      expect(notifyMock.success).toHaveBeenCalledExactlyOnceWith('2 medicines added');
      expect(notifyMock.info).toHaveBeenCalledExactlyOnceWith(
        'Nothing new to add — these medicines are already in this prescription',
      );
      expect((await savedFields(user, drawer)).names).toEqual([
        'Flubolt 400',
        'Levocet 5',
      ]);
    });

    it('repeats after a kit that shares a medicine without doubling it', async () => {
      const { user, drawer } = await openNew();
      await user.click(chip(drawer, KIT));
      await user.click(chip(drawer, 'repeat'));
      expect(await savedFields(user, drawer)).toEqual({
        names: ['Flubolt 400', 'Clonix-B Lotion', 'Levocet 5'],
        advice: 'Avoid sun',
      });
    });

    it('keeps the typed advice when the old prescription has none', async () => {
      rxWorld.prescriptions = [{ ...LAST, advice: null }];
      const { user, drawer } = await openNew();
      await typeAdvice(user, drawer, 'No pregnancy');
      await user.click(chip(drawer, 'repeat'));
      expect((await savedFields(user, drawer)).advice).toBe('No pregnancy');
    });

    it('says the notes were added when only they were missing', async () => {
      const { user, drawer } = await openNew();
      await typeMedicines(user, 'Flubolt 400', 'Levocet 5');
      notifyMock.success.mockClear();
      await user.click(chip(drawer, 'repeat'));
      expect(notifyMock.success).toHaveBeenCalledExactlyOnceWith('Notes added');
      expect(notifyMock.info).not.toHaveBeenCalled();
      expect((await savedFields(user, drawer)).advice).toBe('Avoid sun');
    });
  });

  describe('30 medicines at most (bug 64)', () => {
    const MOST = '30 medicines is the most one prescription holds.';
    const LIMIT_TOAST = { id: 'rx-limit' };
    const named = (count: number, name: string) =>
      Array.from({ length: count }, (_, index) =>
        prescriptionLine({ medicineName: `${name} ${String.fromCharCode(65 + index)}` }),
      );
    const chip = (drawer: HTMLElement, id: string) =>
      within(drawer).getByTestId(`rx-drawer-quick-fill-${id}`);
    const rowCount = (drawer: HTMLElement) =>
      within(drawer).getAllByTestId('rx-items-row').length;
    const quickLine = (drawer: HTMLElement) =>
      within(drawer).getByRole('combobox', { name: 'Quick add' });

    /** New prescription holding `count` medicines; its last Rx has six others and an advice. */
    async function openHolding(count: number) {
      resetRxWorld({
        prescriptions: [
          prescriptionRecord({ status: 'approved', items: named(6, 'Old') }),
        ],
        kits: [{ id: 'rxk_big', name: 'Big kit', items: named(count, 'Mine') }],
      });
      const view = await openNew();
      await view.user.click(chip(view.drawer, 'kit-rxk_big'));
      expect(rowCount(view.drawer)).toBe(count);
      for (const fn of Object.values(notifyMock)) fn.mockClear();
      return view;
    }

    it('adds what fits of Repeat to 28 typed, in order, and says 4 were not added', async () => {
      const { user, drawer } = await openHolding(28);
      await user.click(chip(drawer, 'repeat'));
      expect(notifyMock.success).toHaveBeenCalledExactlyOnceWith('2 medicines added');
      expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(
        `${MOST} 4 were not added.`,
        LIMIT_TOAST,
      );
      await user.click(within(drawer).getByTestId('rx-drawer-save'));
      await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
      const names = rxServerApi.createPrescription.mock.lastCall?.[0].fields.items.map(
        (item) => item.medicineName,
      );
      expect(names).toEqual(
        [...named(28, 'Mine'), ...named(2, 'Old')].map((item) => item.medicineName),
      );
    });

    it('adds nothing at the limit, also on a double click, and says so', async () => {
      const { user, drawer } = await openHolding(30);
      await user.dblClick(chip(drawer, 'repeat'));
      expect(rowCount(drawer)).toBe(30);
      expect(notifyMock.warning).toHaveBeenCalledWith(
        `${MOST} 6 were not added.`,
        LIMIT_TOAST,
      );
      expect(notifyMock.success).not.toHaveBeenCalledWith(
        expect.stringMatching(/medicines? added/),
      );
    });

    it('keeps the quick line’s text at 30 and adds nothing', async () => {
      const { user, drawer } = await openHolding(30);
      await user.type(quickLine(drawer), 'doxy bd 5d{Enter}');
      expect(rowCount(drawer)).toBe(30);
      expect(quickLine(drawer)).toHaveValue('doxy bd 5d');
      expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(
        `${MOST} 1 was not added.`,
        LIMIT_TOAST,
      );
      expect(notifyMock.success).not.toHaveBeenCalled();
    });

    it('stops "+ Add medicine" at 30 rows', async () => {
      const { user, drawer } = await openHolding(29);
      const add = within(drawer).getByTestId('rx-items-add');
      await user.click(add);
      expect(rowCount(drawer)).toBe(30);
      expect(notifyMock.warning).not.toHaveBeenCalled();
      await user.click(add);
      expect(rowCount(drawer)).toBe(30);
      expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(MOST, LIMIT_TOAST);
    });

    it('holds the side panel’s Add all and + Add to it', async () => {
      const { user, drawer } = await openHolding(29);
      await user.click(within(drawer).getByTestId('rx-sidekick-earlier-add-all'));
      expect(rowCount(drawer)).toBe(30);
      expect(notifyMock.success).toHaveBeenCalledExactlyOnceWith(`${fsi('Old A')} added`);
      expect(notifyMock.warning).toHaveBeenLastCalledWith(
        `${MOST} 5 were not added.`,
        LIMIT_TOAST,
      );
      await user.click(
        within(drawer).getAllByTestId('rx-sidekick-earlier-add')[0] as HTMLElement,
      );
      expect(rowCount(drawer)).toBe(30);
      expect(notifyMock.warning).toHaveBeenLastCalledWith(
        `${MOST} 1 was not added.`,
        LIMIT_TOAST,
      );
    });

    it('keeps in the Pad the lines that did not fit', async () => {
      const { user, drawer } = await openHolding(29);
      await user.click(within(drawer).getByTestId('rx-pad-toggle'));
      const pad = within(drawer).getByRole('textbox', { name: 'Rx Pad' });
      await waitFor(() => expect(pad).toHaveFocus());
      await user.paste('doxy bd 5d\nkojic gel face\nlevocet hs');
      await user.keyboard('{Control>}{Enter}{/Control}');
      expect(rowCount(drawer)).toBe(30);
      expect(notifyMock.success).toHaveBeenCalledExactlyOnceWith('1 medicine added');
      expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(
        `${MOST} 2 were not added.`,
        LIMIT_TOAST,
      );
      expect(pad).toHaveValue('kojic gel face\nlevocet hs');
    });

    it('counts and keeps the Pad’s lines past the thirtieth too', async () => {
      const { user, drawer } = await openNew();
      await user.click(within(drawer).getByTestId('rx-pad-toggle'));
      const pad = within(drawer).getByRole('textbox', { name: 'Rx Pad' });
      await waitFor(() => expect(pad).toHaveFocus());
      const names = named(33, 'Pasted').map((item) => item.medicineName);
      await user.paste(names.join('\n'));
      await user.keyboard('{Control>}{Enter}{/Control}');
      expect(rowCount(drawer)).toBe(30);
      expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(
        `${MOST} 3 were not added.`,
        LIMIT_TOAST,
      );
      expect(pad).toHaveValue(names.slice(30).join('\n'));
    });
  });

  describe('earlier lines written before days had a field (bugs 43, 48, 64)', () => {
    const olderItems = toPrescriptionKit(
      prescriptionKitWire.parse({
        id: 'rxk_older',
        name: 'Older',
        items: [
          {
            medicine_name: 'Doxy 100',
            dose_morning: 1,
            dose_night: 1,
            quantity: 14,
            remarks: '7 days · with water',
          },
          {
            medicine_name: 'Clindac gel',
            dose_night: 1,
            quantity: 30,
            remarks: '30 days',
          },
        ],
      }),
    ).items;
    const sentItems = async (
      user: ReturnType<typeof userEvent.setup>,
      drawer: HTMLElement,
    ) => {
      await user.click(within(drawer).getByTestId('rx-drawer-save'));
      await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
      return rxServerApi.createPrescription.mock.lastCall?.[0].fields.items;
    };
    const OLD_DOXY = {
      medicineName: 'Doxy 100',
      days: 7,
      qty: 14,
      remarks: 'with water',
    };
    const OLD_GEL = { medicineName: 'Clindac gel', days: 30, qty: 1, remarks: null };

    it('keeps a medicine typed with other days as typed, and repeats the rest once', async () => {
      rxWorld.prescriptions = [prescriptionRecord({ items: olderItems })];
      const { user, drawer } = await openNew();
      await user.type(
        await within(drawer).findByRole('combobox', { name: 'Quick add' }),
        'doxy 100 1-0-1 10d{Enter}',
      );
      await user.dblClick(within(drawer).getByTestId('rx-drawer-quick-fill-repeat'));
      const items = await sentItems(user, drawer);
      expect(items).toHaveLength(2);
      expect(items?.[0]).toMatchObject({ medicineName: 'Doxy 100', days: 10, qty: 20 });
      expect(items?.[1]).toMatchObject(OLD_GEL);
    });

    it('reads the days and one tube the same from a kit in the URL', async () => {
      resetRxWorld({ prescriptions: [], kits: [{ ...HAIR_FALL, items: olderItems }] });
      const user = userEvent.setup();
      renderPrescriptions(url(`/create?kit=${HAIR_FALL.id}`), {
        member: { role: 'admin' },
      });
      const items = await sentItems(user, await screen.findByTestId('rx-drawer'));
      expect(items).toMatchObject([OLD_DOXY, OLD_GEL]);
    });

    it('continues a stopped tube as one, from the side panel', async () => {
      rxWorld.prescriptions = [prescriptionRecord({ items: olderItems })];
      const { user, drawer } = await openNew();
      const [, gel] = await within(drawer).findAllByTestId('rx-sidekick-continue');
      await user.click(gel as HTMLElement);
      expect(await sentItems(user, drawer)).toMatchObject([OLD_GEL]);
    });
  });

  it('shows the server’s field errors on the line it names and opens Medicines', async () => {
    rxServerApi.createPrescription.mockRejectedValueOnce(
      new HttpError('Invalid', 400, '/app/patients/…/prescriptions', 'POST', {
        error: {
          type: 'validation_error',
          errors: [
            { field: 'body.items/1/quantity', message: 'Too small: expected >=1' },
          ],
        },
      }),
    );
    const { user, drawer } = await openNew(DRAFTER);
    await user.click(
      within(drawer).getByTestId(`rx-drawer-quick-fill-kit-${HAIR_FALL.id}`),
    );
    await user.click(within(drawer).getByTestId('rx-drawer-step-notes-trigger'));
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() =>
      // In plain words, at its medicine — never the server's own check.
      expect(notifyMock.error).toHaveBeenCalledWith(
        expect.stringMatching(/ · Qty was not accepted\. Change it and save again\.$/),
      ),
    );
    expect(within(drawer).getByTestId('rx-drawer-step-medicines')).toHaveAttribute(
      'data-status',
      'open',
    );
  });

  it('edits a draft — no Print on it (bug 70) — and saves it with its updated_at, approving it', async () => {
    const { user, drawer, router } = await openEdit();
    expect(within(drawer).getByTestId('rx-drawer-title')).toHaveTextContent(
      'Edit prescription',
    );
    expect(within(drawer).getByTestId('rx-drawer-tag')).toHaveTextContent('#500');
    expect(within(drawer).getByTestId('rx-drawer-badges')).toHaveTextContent('Draft');
    expect(
      within(drawer).queryByTestId('rx-drawer-quick-fill-print'),
    ).not.toBeInTheDocument();
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Prescription #500 approved'),
    );
    expect(rxServerApi.updatePrescription).toHaveBeenCalledWith(
      expect.objectContaining({
        prescriptionId: TEST_PRESCRIPTION_ID,
        expectedUpdatedAt: '2026-10-01T05:00:00.000Z',
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(url('')));
  });

  describe('the follow-up of a prescription opened to edit (bug 190)', () => {
    /** A visit booked ten days after the draft's day (1 Oct). */
    const NEXT_VISIT = '2026-10-11';
    beforeEach(() => {
      bookings.rows = [
        appointmentRow({
          date: NEXT_VISIT,
          status: 'scheduled',
          contactId: TEST_CONTACT_ID,
        }),
      ];
    });

    it('keeps a draft saved without one as it is — never refilled on reopen (m2)', async () => {
      const { user, drawer } = await openEdit();
      await user.click(within(drawer).getByTestId('rx-drawer-step-prescription-trigger'));
      await waitFor(() => expect(fetchPersonAppointments).toHaveBeenCalled());
      await act(async () => {});
      expect(
        within(drawer).getByTestId('rx-drawer-follow-up-date'),
      ).not.toHaveTextContent('11 Oct, 2026');
      // Untouched: closing it asks nothing.
      await user.click(within(drawer).getByTestId('rx-drawer-close'));
      expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
      await waitFor(() => expect(screen.queryByTestId('rx-drawer')).toBeNull());
    });

    it('keeps a draft’s saved date', async () => {
      rxWorld.prescriptions = [prescriptionRecord({ followUpDate: '2026-10-20' })];
      const { user, drawer } = await openEdit();
      await user.click(within(drawer).getByTestId('rx-drawer-save'));
      await waitFor(() => expect(rxServerApi.updatePrescription).toHaveBeenCalled());
      expect(rxServerApi.updatePrescription.mock.lastCall?.[0].fields.followUpDate).toBe(
        '2026-10-20',
      );
    });

    it('never fills an approved prescription — its sheet prints what was saved', async () => {
      rxWorld.prescriptions = [prescriptionRecord({ status: 'approved' })];
      const { user, drawer } = await openEdit();
      await user.click(within(drawer).getByTestId('rx-drawer-quick-fill-print'));
      await waitFor(() => expect(printMock).toHaveBeenCalledTimes(1));
      const [sheet] = (printMock.mock.lastCall ?? []) as unknown as [
        ReactElement<PrescriptionPrintProps>?,
      ];
      expect(sheet?.props.prescription.followUpDate).toBeNull();
    });
  });

  describe('a new prescription’s save waits for the bookings’ read (bug 190, m3)', () => {
    const NEXT_VISIT = addCivilDays(appToday(), 10);
    /** Holds the bookings' read back until `answer()`. */
    const holdRead = () => {
      const read = Promise.withResolvers<void>();
      bookings.held = read.promise;
      bookings.rows = [
        appointmentRow({
          date: NEXT_VISIT,
          status: 'scheduled',
          contactId: TEST_CONTACT_ID,
        }),
      ];
      return () => read.resolve();
    };
    const created = () => rxServerApi.createPrescription.mock.lastCall?.[0].fields;

    it('saves with the booked date when the read lands within the wait, “Saving…” meanwhile', async () => {
      const answer = holdRead();
      const { user, drawer } = await openNew();
      await user.click(
        within(drawer).getByTestId(`rx-drawer-quick-fill-kit-${HAIR_FALL.id}`),
      );
      await user.click(within(drawer).getByTestId('rx-drawer-save'));
      await waitFor(() =>
        expect(within(drawer).getByTestId('rx-drawer-save')).toHaveTextContent('Saving…'),
      );
      expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
      act(() => answer());
      await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
      expect(created()?.followUpDate).toBe(NEXT_VISIT);
    });

    it('goes on without it after four seconds', async () => {
      holdRead();
      const { user, drawer } = await openNew();
      await user.click(
        within(drawer).getByTestId(`rx-drawer-quick-fill-kit-${HAIR_FALL.id}`),
      );
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        fireEvent.click(within(drawer).getByTestId('rx-drawer-save'));
        await act(() => vi.advanceTimersByTimeAsync(RX_FOLLOW_UP_WAIT_MS - 500));
        expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
        await act(() => vi.advanceTimersByTimeAsync(1_000));
        await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
      } finally {
        vi.useRealTimers();
      }
      expect(created()?.followUpDate).toBeNull();
    });
  });

  it('offers Reload when someone saved the draft meanwhile, and reads it again', async () => {
    const { user, drawer } = await openEdit();
    // Saved elsewhere since the drawer read it.
    rxWorld.prescriptions = [
      prescriptionRecord({ updatedAt: '2026-10-02T09:00:00.000Z' }),
    ];
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
    const options = notifyMock.error.mock.lastCall?.[1] as {
      action?: { label: string; onClick: () => void };
    };
    expect(options.action?.label).toBe('Reload');
    rxServerApi.fetchPrescription.mockClear();
    options.action?.onClick();
    await waitFor(() => expect(rxServerApi.fetchPrescription).toHaveBeenCalled());
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith('Prescription #500 approved'),
    );
  });

  it('reads an approved prescription only — it can print, not change or go', async () => {
    rxWorld.prescriptions = [prescriptionRecord({ status: 'approved' })];
    const { user, drawer } = await openEdit();
    expect(within(drawer).getByTestId('rx-drawer-approved')).toHaveTextContent(
      'an approved prescription can’t be changed',
    );
    expect(within(drawer).getByTestId('rx-drawer-badges')).toHaveTextContent('Approved');
    expect(within(drawer).queryByTestId('rx-drawer-save')).not.toBeInTheDocument();
    expect(within(drawer).queryByTestId('rx-drawer-delete')).not.toBeInTheDocument();
    await user.click(within(drawer).getByTestId('rx-drawer-quick-fill-print'));
    await waitFor(() => expect(printMock).toHaveBeenCalledTimes(1));
    expect(printedStatus()).toBe('approved');
  });

  it('reads only for a member without the Rx gate (S:37)', async () => {
    const { drawer } = await openEdit({ role: 'front_desk' });
    expect(within(drawer).queryByTestId('rx-drawer-save')).not.toBeInTheDocument();
    expect(within(drawer).getByTestId('rx-drawer-summary')).toHaveTextContent(
      'View only · your role can’t change this',
    );
  });

  it('deletes a draft with a reason, offering Undo that restores it', async () => {
    const { user, drawer, router } = await openEdit();
    await user.click(within(drawer).getByTestId('rx-drawer-delete'));
    const confirm = await screen.findByTestId('confirm-dialog');
    expect(within(confirm).getByTestId('confirm-record')).toHaveTextContent(
      'Prescription #500',
    );
    await user.click(within(confirm).getByTestId('confirm-reason-mistake'));
    await user.click(within(confirm).getByTestId('confirm-accept'));
    await waitFor(() => expect(router.state.location.pathname).toBe(url('')));
    expect(rxServerApi.deletePrescription).toHaveBeenCalledWith({
      patientId: TEST_PATIENT_ID,
      prescriptionId: TEST_PRESCRIPTION_ID,
      reason: 'mistake',
      note: null,
    });
    expect(notifyMock.undo).toHaveBeenCalledWith('Prescription deleted', {
      onUndo: expect.any(Function),
    });
    const [, { onUndo }] = notifyMock.undo.mock.lastCall as [
      string,
      { onUndo: () => void },
    ];
    onUndo();
    await waitFor(() => expect(rxServerApi.restorePrescription).toHaveBeenCalled());
    expect(rxWorld.prescriptions.map((prescription) => prescription.id)).toEqual([
      TEST_PRESCRIPTION_ID,
    ]);
  });

  it('in the visit flow: writes at the visit’s booking, approves and prints (L-64)', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderPrescriptions(url(''), {
      ui: (
        <PrescriptionDrawer
          prescription={null}
          patient={patientRecord()}
          history={[]}
          catalog={undefined}
          kits={[HAIR_FALL]}
          defaultDoctorId={DOCTOR_NISHA.id}
          access={{
            writes: true,
            approves: true,
            deletes: false,
            sells: false,
            editsPatient: true,
          }}
          today="2026-10-03"
          visit={{ appointmentId: 'appt_sana0000000000000000', fromToday: true }}
          onClose={onClose}
        />
      ),
    });
    const drawer = await screen.findByTestId('rx-drawer');
    const save = within(drawer).getByTestId('rx-drawer-save');
    expect(save).toHaveTextContent('Approve · print · send to pharmacy');
    await user.click(
      within(drawer).getByTestId(`rx-drawer-quick-fill-kit-${HAIR_FALL.id}`),
    );
    await user.click(save);
    await waitFor(() => expect(printMock).toHaveBeenCalledTimes(1));
    // The sheet is the approved record's: never marked DRAFT (bug 70).
    expect(printedStatus()).toBe('approved');
    expect(rxServerApi.createPrescription.mock.lastCall?.[0]).toMatchObject({
      appointmentId: 'appt_sana0000000000000000',
    });
    expect(written()?.status).toBe('approved');
    expect(onClose).toHaveBeenCalled();
  });

  it('in the visit flow: "Save & sell" comes back to the same visit (bug 187)', async () => {
    const user = userEvent.setup();
    const { router } = renderPrescriptions(url(''), {
      ui: (
        <PrescriptionDrawer
          prescription={null}
          patient={patientRecord()}
          history={[]}
          catalog={undefined}
          kits={[HAIR_FALL]}
          defaultDoctorId={DOCTOR_NISHA.id}
          access={{
            writes: true,
            approves: true,
            deletes: false,
            sells: true,
            editsPatient: true,
          }}
          today="2026-10-03"
          visit={{ appointmentId: 'appt_sana0000000000000000', fromToday: true }}
          onClose={vi.fn()}
        />
      ),
    });
    const drawer = await screen.findByTestId('rx-drawer');
    await user.click(
      within(drawer).getByTestId(`rx-drawer-quick-fill-kit-${HAIR_FALL.id}`),
    );
    await user.click(within(drawer).getByTestId('rx-drawer-save-and-add'));
    await waitFor(() =>
      expect(shownLocation(router).pathname).toBe(
        '/organization/acme/medical/sales/create',
      ),
    );
    expect(shownLocation(router).search).toMatchObject({
      from: `patients/${TEST_PATIENT_ID}/timeline?visit=open&appointment=appt_sana0000000000000000&from=today`,
    });
  });
});

describe('the prescription composer (feat-prescription-composer)', () => {
  const SEPTRAN = {
    id: 'med_septran0000000000000000',
    name: 'Septran DS',
    composition: 'Sulfamethoxazole 800 mg + Trimethoprim 160 mg',
    stock: 6,
  };
  const BACTRIM = {
    id: 'med_bactrim0000000000000000',
    name: 'Bactrim',
    composition: 'Sulfamethoxazole 400 mg + Trimethoprim 80 mg',
    stock: 3,
  };
  const GLYCOLAC = {
    id: 'med_glycolac000000000000',
    name: 'Glycolac Cream',
    composition: null,
    stock: 4,
  };
  /** Priya, allergic to sulfa drugs. */
  const allergicFile = () =>
    patientFile({ patient: patientRecord({ allergies: ['Sulfa drugs'] }) });

  async function openNewFor(file = patientFile()) {
    const user = userEvent.setup();
    const view = renderPrescriptions(url('/create'), { member: { role: 'admin' }, file });
    const drawer = await screen.findByTestId('rx-drawer');
    return { ...view, user, drawer };
  }

  it('opens a new prescription on Medicines, the quick line focused and its list closed', async () => {
    const { drawer } = await openNew();
    expect(within(drawer).getByTestId('rx-drawer-step-medicines')).toHaveAttribute(
      'data-status',
      'open',
    );
    const line = within(drawer).getByRole('combobox', { name: 'Quick add' });
    await waitFor(() => expect(line).toHaveFocus());
    expect(screen.queryByTestId('rx-quick-line-matches')).toBeNull();
  });

  it('opens an edit on Medicines, its title keeping the focus', async () => {
    const { drawer } = await openEdit();
    expect(within(drawer).getByTestId('rx-drawer-step-medicines')).toHaveAttribute(
      'data-status',
      'open',
    );
    await waitFor(() =>
      expect(within(drawer).getByTestId('rx-drawer-title')).toHaveFocus(),
    );
  });

  it('reads a pasted prescription in the Pad and adds every readable line', async () => {
    rxWorld.medicines = [GLYCOLAC];
    const { user, drawer } = await openNew();
    const toggle = within(drawer).getByTestId('rx-pad-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const pad = within(drawer).getByTestId('rx-pad');
    const input = within(pad).getByRole('textbox', { name: 'Rx Pad' });
    await waitFor(() => expect(input).toHaveFocus());

    await user.paste('1. Tab. glyco 1-0-1 af 10d\n- kojic gel face\n0-0-1');

    expect(
      within(pad)
        .getAllByTestId('rx-pad-line')
        .map((line) => line.dataset.kind),
    ).toEqual(['found', 'typed', 'unreadable']);
    expect(within(pad).getByTestId('rx-pad-summary')).toHaveTextContent(
      '3 lines · 1 found · 1 new · 1 skipped',
    );
    expect(within(pad).getAllByTestId('rx-pad-line')[0]).toHaveTextContent('4 in stock');
    expect(within(pad).getByTestId('rx-pad-add')).toHaveTextContent('Add 2 medicines');

    await user.keyboard('{Control>}{Enter}{/Control}');

    expect(notifyMock.success).toHaveBeenCalledWith('2 medicines added');
    expect(input).toHaveValue('');
    const rows = within(drawer).getAllByTestId('rx-items-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByTestId('rx-items-qty')).toHaveValue('1');
    expect(within(drawer).getByTestId('rx-drawer-badges')).toHaveTextContent(
      '2 medicines',
    );
  });

  it('closes the Pad with Esc and keeps the drawer, the focus back on its toggle', async () => {
    const { user, drawer } = await openNew();
    await user.click(within(drawer).getByTestId('rx-pad-toggle'));
    await waitFor(() =>
      expect(within(drawer).getByRole('textbox', { name: 'Rx Pad' })).toHaveFocus(),
    );
    await user.keyboard('{Escape}');
    expect(within(drawer).queryByTestId('rx-pad')).toBeNull();
    expect(screen.getByTestId('rx-drawer')).toBeVisible();
    expect(within(drawer).getByTestId('rx-pad-toggle')).toHaveFocus();
  });

  /** Adds a medicine through the quick line, as a doctor types it. */
  async function quickAdd(
    user: ReturnType<typeof userEvent.setup>,
    drawer: HTMLElement,
    text: string,
  ) {
    await user.type(within(drawer).getByRole('combobox', { name: 'Quick add' }), text);
    await user.keyboard('{Enter}');
  }

  it('warns under the matching row — no dialog — and holds the save until it is kept', async () => {
    rxWorld.medicines = [SEPTRAN, BACTRIM];
    const { user, drawer } = await openNewFor(allergicFile());
    const band = within(drawer).getByTestId('rx-drawer-allergy-band');
    expect(band).toHaveTextContent('Allergies: Sulfa drugs');

    await quickAdd(user, drawer, 'septran bd');
    expect(within(band).getByTestId('rx-drawer-allergy-band-match')).toHaveTextContent(
      `${fsi('Septran DS')} matches ${fsi('Sulfa drugs')}`,
    );
    const warning = within(drawer).getByTestId('rx-items-allergy');
    expect(warning).toHaveTextContent(
      `Septran DS — Patient is allergic to ${fsi('Sulfa drugs')}`,
    );
    expect(warning.closest('[data-testid="rx-items-row"]')).not.toBeNull();

    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
    expect(notifyMock.warning).toHaveBeenCalledWith(
      `${fsi('Septran DS')} matches an allergy — keep it or remove it first`,
      { id: 'rx-allergy-held' },
    );
    const keep = within(drawer).getByTestId('rx-items-allergy-keep');
    await waitFor(() => expect(keep).toHaveFocus());
    expect(keep).toHaveAccessibleName(`Keep ${fsi('Septran DS')} — prescribed knowingly`);

    await user.click(keep);
    const kept = within(drawer).getByTestId('rx-items-allergy');
    expect(kept).toHaveAttribute('data-kept', 'true');
    expect(kept).toHaveTextContent(
      `Kept knowingly despite the ${fsi('Sulfa drugs')} allergy`,
    );

    // A warning added later never takes the focus unasked; the next held save asks for it.
    const line = within(drawer).getByRole('combobox', { name: 'Quick add' });
    await quickAdd(user, drawer, 'bactrim');
    expect(within(drawer).getAllByTestId('rx-items-allergy')).toHaveLength(2);
    expect(line).toHaveFocus();
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() =>
      expect(within(drawer).getByTestId('rx-items-allergy-keep')).toHaveFocus(),
    );
    await user.click(within(drawer).getByTestId('rx-items-allergy-keep'));
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
    expect(
      rxServerApi.createPrescription.mock.lastCall?.[0].fields.items[0]?.medicineName,
    ).toBe('Septran DS');
  });

  it('removes a matching line from its warning', async () => {
    rxWorld.medicines = [SEPTRAN];
    const { user, drawer } = await openNewFor(allergicFile());
    await quickAdd(user, drawer, 'septran bd');
    await user.click(within(drawer).getByTestId('rx-items-allergy-remove'));
    expect(within(drawer).queryByTestId('rx-items-allergy')).toBeNull();
    expect(within(drawer).getAllByTestId('rx-items-row')).toHaveLength(1);
    expect(within(drawer).getByTestId('rx-drawer-badges')).toHaveTextContent(
      '0 medicines',
    );
  });

  it('names each row’s source — the store’s stock, or outside — and switches it', async () => {
    rxWorld.medicines = [SEPTRAN];
    const { user, drawer } = await openNew();
    await quickAdd(user, drawer, 'septran');
    const trigger = () =>
      within(drawer).getAllByTestId('rx-items-medicine')[0] as HTMLElement;
    expect(trigger()).toHaveAttribute('data-source', 'stocked');
    expect(trigger()).toHaveAccessibleName(
      'Medicine · Septran DS · 6 in your medical store',
    );

    await user.click(trigger());
    await user.click(await screen.findByTestId('rx-items-medicine-to-outside'));
    expect(trigger()).toHaveAttribute('data-source', 'outside');
    expect(trigger()).toHaveTextContent('Septran DSOutside');

    await user.click(trigger());
    await user.click(await screen.findByTestId('rx-items-medicine-to-store'));
    expect(trigger()).toHaveAttribute('data-source', 'stocked');
  });

  it('sets the dose, days and meal with one click each on one line (change-prescription-one-line)', async () => {
    rxWorld.medicines = [SEPTRAN];
    const { user, drawer } = await openNew();
    await quickAdd(user, drawer, 'septran');
    const row = within(drawer).getAllByTestId('rx-items-row')[0] as HTMLElement;
    const chip = (id: string) => within(row).getByTestId(`rx-items-${id}`);
    // The line's number keeps each medicine apart (D7).
    expect(chip('medicine-number')).toHaveTextContent('1');
    await user.click(chip('dose-morning'));
    expect(chip('dose-morning')).toHaveAttribute('aria-pressed', 'true');
    await user.click(chip('dose-morning'));
    expect(chip('dose-morning')).toHaveAttribute('aria-pressed', 'false');

    await user.click(chip('dose-morning'));
    await user.click(chip('dose-night'));
    expect(chip('dose-night')).toHaveAttribute('aria-pressed', 'true');
    // The taps read as the dose itself: 1 0 1, then SOS (×2 is in More, D5).
    expect(
      within(chip('dose'))
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['1', '0', '1', 'SOS']);
    await user.click(chip('days-10'));
    expect(chip('days-10')).toHaveAttribute('aria-pressed', 'true');
    expect(chip('qty')).toHaveValue('20');

    // A second click clears; the box takes a course the segments lack.
    await user.click(chip('days-10'));
    expect(chip('days-10')).toHaveAttribute('aria-pressed', 'false');
    await user.type(chip('days-other'), '12');
    expect(chip('days-other')).toHaveValue('12');
    expect(chip('qty')).toHaveValue('24');
    // A part of a day is refused as typed: 1.5 is never 15 days (bug 91).
    await user.tab();
    // The caret stays where Arabic digits are typed: 1|2 → 132.
    await user.type(chip('days-other'), '٠', {
      initialSelectionStart: 1,
      initialSelectionEnd: 1,
    });
    await user.keyboard('{Backspace}٣');
    expect(chip('days-other')).toHaveValue('132');
    await user.clear(chip('days-other'));
    await user.type(chip('days-other'), '1.5');
    expect(chip('days-other')).toHaveValue('1.5');
    expect(chip('days-other')).toBeInvalid();
    await user.clear(chip('days-other'));
    await user.type(chip('days-other'), '1,5');
    expect(chip('days-other')).toHaveValue('1,5');
    await user.tab();
    expect(chip('qty')).toHaveValue('24');
    await user.clear(chip('days-other'));
    await user.type(chip('days-other'), '12');
    expect(chip('days-other')).toBeValid();

    // Meal is on the line (D3): Before · After, then More — no second row of options.
    expect(chip('directions').closest('[data-column]')).toHaveAttribute(
      'data-column',
      'directions',
    );
    expect(chip('directions')).toHaveAccessibleName('Meal');
    expect(
      within(chip('directions'))
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual(['Before', 'After', 'More for this medicine']);
    expect(chip('directions-before')).toHaveAttribute('title', 'Before meal');
    await user.click(chip('directions-after'));
    expect(chip('directions-after')).toHaveAttribute('aria-pressed', 'true');
    expect(within(row).queryByTestId('rx-items-rail')).toBeNull();

    // More (D4): ×2 and the note; what is set there shows on the line.
    await user.click(chip('directions-more'));
    await user.click(screen.getByTestId('rx-items-dose-double'));
    expect(chip('dose-night')).toHaveAccessibleName('Night · 2');
    expect(chip('qty')).toHaveValue('48');
    await user.type(screen.getByTestId('rx-items-remarks'), 'with water');
    await user.keyboard('{Escape}');
    expect(chip('directions-more')).toHaveTextContent('×2');
    expect(chip('directions-more')).toHaveAccessibleName('More for this medicine · ×2');
    // The note shows under its line, once written (D6).
    expect(within(row).getByTestId('rx-items-note-line')).toHaveTextContent('with water');

    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
    expect(
      rxServerApi.createPrescription.mock.lastCall?.[0].fields.items[0],
    ).toMatchObject({
      doseMorning: 2,
      doseNight: 2,
      meal: 'after',
      days: 12,
      qty: 48,
      remarks: 'with water',
    });
  });

  it('gives a skin medicine its places on the line and its timings in More', async () => {
    rxWorld.medicines = [GLYCOLAC];
    const { user, drawer } = await openNew();
    await quickAdd(user, drawer, 'glyco');
    const row = within(drawer).getAllByTestId('rx-items-row')[0] as HTMLElement;
    const directions = within(row).getByTestId('rx-items-directions');
    expect(directions).toHaveAccessibleName('Where');
    await user.click(within(directions).getByTestId('rx-items-directions-face'));
    expect(within(directions).getByTestId('rx-items-directions-face')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(directions).getByTestId('rx-items-directions-more'));
    const when = screen.getByTestId('rx-items-when');
    expect(
      within(when)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual([
      'Night',
      'Morning',
      'Morning & night',
      'Alternate days',
      'Thrice a week',
      'Once a week',
    ]);
    await user.click(within(when).getByTestId('rx-items-when-thrice_week'));
    // Every place is in More, the line's two among them.
    await user.click(screen.getByTestId('rx-items-where-neck'));
    await user.keyboard('{Escape}');
    // A place beyond the two, and the timing, show on the line, lit.
    const more = within(row).getByTestId('rx-items-directions-more');
    expect(more).toHaveTextContent('Neck+1');
    expect(more).toHaveAccessibleName('More for this medicine · Neck · Thrice a week');
    expect(within(directions).getByTestId('rx-items-directions-face')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('keeps Days and Meal on the line where the table has room (D9)', async () => {
    rxWorld.medicines = [SEPTRAN];
    tableWidth.value = 896;
    const { user, drawer } = await openNew();
    await quickAdd(user, drawer, 'septran bd');
    const header = within(drawer).getByTestId('rx-items-header');
    expect(header).toHaveTextContent('Days');
    expect(header).toHaveTextContent('Meal · Where');
    const row = within(drawer).getAllByTestId('rx-items-row')[0] as HTMLElement;
    expect(
      within(row).getByTestId('rx-items-days').closest('[data-column]'),
    ).toHaveAttribute('data-column', 'days');
    // Nothing under the line: no rail, and no note until one is written.
    expect(within(row).queryByTestId('rx-items-rail')).toBeNull();
    expect(within(row).queryByTestId('rx-items-note-line')).toBeNull();
  });

  it('grows the medicine picker to 44px on touch only (change-prescription-touch-picker D3)', async () => {
    rxWorld.medicines = [SEPTRAN];
    const { user, drawer } = await openNew();
    await quickAdd(user, drawer, 'septran bd');
    const row = within(drawer).getAllByTestId('rx-items-row')[0] as HTMLElement;
    // 32px with a mouse, the shared small trigger; 44px on a coarse pointer, set by this line
    // alone through `rx-medicine-trigger` (prescription-drawer.css, pinned by its own test).
    expect(within(row).getByTestId('rx-items-medicine')).toHaveClass(
      'min-h-8',
      'rx-medicine-trigger',
    );
  });

  it('folds Days and Meal under the medicine where the table is narrow', async () => {
    rxWorld.medicines = [SEPTRAN];
    tableWidth.value = 640;
    const { user, drawer } = await openNew();
    await quickAdd(user, drawer, 'septran bd');
    const header = within(drawer).getByTestId('rx-items-header');
    expect(header).not.toHaveTextContent('Days');
    expect(header).not.toHaveTextContent('Meal');
    const row = within(drawer).getAllByTestId('rx-items-row')[0] as HTMLElement;
    expect(row.querySelector('[data-column="days"]')).toBeNull();
    const rail = within(row).getByTestId('rx-items-rail');
    expect(rail).toContainElement(within(row).getByTestId('rx-items-directions'));
    await user.click(within(rail).getByTestId('rx-items-days-5'));
    expect(within(rail).getByTestId('rx-items-days-5')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(row).getByTestId('rx-items-qty')).toHaveValue('10');
  });

  it('puts every line on the same course in one click', async () => {
    rxWorld.medicines = [SEPTRAN, GLYCOLAC];
    const { user, drawer } = await openNew();
    expect(within(drawer).queryByTestId('rx-items-all-days')).toBeNull();
    await quickAdd(user, drawer, 'septran bd');
    await quickAdd(user, drawer, 'glyco');
    await user.click(within(drawer).getByTestId('rx-items-all-days-14'));
    for (const row of within(drawer).getAllByTestId('rx-items-row')) {
      expect(within(row).getByTestId('rx-items-days-14')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }
    expect(within(drawer).getByTestId('rx-items-all-days-14')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      within(within(drawer).getAllByTestId('rx-items-row')[0] as HTMLElement).getByTestId(
        'rx-items-qty',
      ),
    ).toHaveValue('28');
  });

  it('makes each tray one Tab stop, the arrow keys moving within it', async () => {
    rxWorld.medicines = [SEPTRAN];
    const { user, drawer } = await openNew();
    await quickAdd(user, drawer, 'septran bd');
    const row = within(drawer).getAllByTestId('rx-items-row')[0] as HTMLElement;
    const dose = within(row).getByTestId('rx-items-dose');
    const chips = within(dose).getAllByRole('button');
    // The lit segment holds the tray's one stop.
    expect(chips.map((chip) => chip.tabIndex)).toEqual([0, -1, -1, -1]);
    chips[0]?.focus();
    await user.keyboard('{ArrowRight}');
    expect(chips[1]).toHaveFocus();
    await user.keyboard('{End}');
    expect(within(dose).getByTestId('rx-items-dose-sos')).toHaveFocus();
  });

  it('steps through the earlier prescriptions and adds their lines', async () => {
    resetRxWorld({
      prescriptions: [
        prescriptionRecord(),
        prescriptionRecord({
          id: 'rx_rx4990000000000000000',
          seq: 499,
          date: '2026-09-01',
          status: 'approved',
          advice: null,
          items: [
            prescriptionLine({
              medicineName: 'Clonix-B Lotion',
              doseNight: 0,
              meal: null,
              timing: 'morning_night',
              bodyPart: 'scalp',
              qty: 1,
              days: 30,
            }),
            prescriptionLine({
              medicineName: 'Kojic Gel',
              meal: null,
              bodyPart: 'face',
              qty: 1,
            }),
          ],
        }),
      ],
      kits: [],
    });
    const { user, drawer } = await openNew();
    const earlier = within(drawer).getByTestId('rx-sidekick-earlier');
    expect(within(earlier).getByTestId('rx-sidekick-earlier-number')).toHaveTextContent(
      '#500',
    );
    expect(earlier).toHaveTextContent('1 of 2');
    expect(earlier).toHaveTextContent('Advice: Avoid sun');

    await user.click(within(earlier).getByTestId('rx-sidekick-earlier-add'));
    expect(notifyMock.success).toHaveBeenCalledWith(`${fsi('Flubolt 400')} added`);
    expect(within(earlier).getByTestId('rx-sidekick-earlier-held')).toHaveTextContent(
      'In this Rx',
    );

    await user.click(within(earlier).getByTestId('rx-sidekick-earlier-older'));
    expect(within(earlier).getByTestId('rx-sidekick-earlier-number')).toHaveTextContent(
      '#499',
    );
    expect(
      within(earlier).getAllByTestId('rx-sidekick-earlier-line')[0],
    ).toHaveTextContent('30 days');
    await user.click(within(earlier).getByTestId('rx-sidekick-earlier-add-all'));
    expect(notifyMock.success).toHaveBeenCalledWith('2 medicines added');
    const rows = within(drawer).getAllByTestId('rx-items-row');
    expect(rows).toHaveLength(3);
    expect(
      within(rows[1] as HTMLElement).getByTestId('rx-items-days-30'),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(within(earlier).getAllByTestId('rx-sidekick-earlier-held')).toHaveLength(2);
  });

  it('keeps the guard quiet for a patient without allergies, or whose allergies it may not see', async () => {
    const { drawer } = await openNewFor(
      patientFile({ patient: patientRecord({ allergies: null }) }),
    );
    expect(within(drawer).queryByTestId('rx-drawer-allergy-band')).toBeNull();
    expect(within(drawer).queryByTestId('rx-sidekick-allergies')).toBeNull();
  });

  describe('allergies in the Rx check panel (bug 69)', () => {
    const box = () => screen.getByTestId('rx-sidekick-allergy-input');
    const rowWarning = () => screen.queryByTestId('rx-items-allergy');
    const save = () => screen.getByTestId('rx-drawer-save');

    it('adds one beside a typed medicine, which warns at once and holds the save', async () => {
      const { user, drawer } = await openNewFor();
      await quickAdd(user, drawer, 'amoxycillin 500 bd 5d');
      expect(within(drawer).getByTestId('rx-sidekick-allergies')).toHaveTextContent(
        'Not asked yet',
      );
      expect(rowWarning()).toBeNull();
      await user.type(box(), 'Penicillin{Enter}{Enter}');
      await waitFor(() =>
        expect(rowWarning()).toHaveTextContent(
          `Patient is allergic to ${fsi('Penicillin')}`,
        ),
      );
      expect(updateAllergies).toHaveBeenCalledTimes(1);
      expect(within(drawer).getByTestId('rx-drawer-allergy-band')).toHaveTextContent(
        'Allergies: Penicillin',
      );
      expect(within(drawer).getAllByTestId('rx-items-row')).toHaveLength(1);
      await user.click(save());
      expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
      expect(notifyMock.warning).toHaveBeenCalledWith(
        expect.stringContaining('matches an allergy'),
        { id: 'rx-allergy-held' },
      );
    });

    it('warns again when a new allergy matches a medicine kept for another one', async () => {
      rxWorld.medicines = [SEPTRAN];
      const { user, drawer } = await openNewFor(allergicFile());
      await quickAdd(user, drawer, 'septran bd');
      await user.click(within(drawer).getByTestId('rx-items-allergy-keep'));
      expect(rowWarning()).toHaveAttribute('data-kept', 'true');
      await user.type(box(), 'Trimethoprim{Enter}');
      await waitFor(() => expect(rowWarning()).toHaveAttribute('data-kept', 'false'));
      expect(rowWarning()).toHaveTextContent('Trimethoprim');
      await user.click(save());
      expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
      await user.click(within(drawer).getByTestId('rx-items-allergy-keep'));
      await user.click(save());
      await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
    });

    it('takes the warning and the band away with the allergy', async () => {
      rxWorld.medicines = [SEPTRAN];
      const { user, drawer } = await openNewFor(allergicFile());
      await quickAdd(user, drawer, 'septran bd');
      expect(rowWarning()).not.toBeNull();
      await user.click(within(drawer).getByTestId('rx-sidekick-allergy-remove-1'));
      await waitFor(() => expect(rowWarning()).toBeNull());
      expect(within(drawer).queryByTestId('rx-drawer-allergy-band')).toBeNull();
      expect(within(drawer).getAllByTestId('rx-items-row')).toHaveLength(1);
    });

    it('marks no known allergies', async () => {
      const { user } = await openNewFor();
      await user.click(screen.getByTestId('rx-sidekick-allergy-none-noneKnown'));
      await waitFor(() =>
        expect(updateAllergies.mock.lastCall?.[0]).toMatchObject({
          allergies: { state: 'noneKnown' },
        }),
      );
      expect(screen.getByTestId('rx-sidekick-allergies')).not.toHaveTextContent(
        'Not asked yet',
      );
    });

    it('says a failed write and keeps the typed allergy and the medicines', async () => {
      updateAllergies.mockRejectedValueOnce(new Error('offline'));
      const { user, drawer } = await openNewFor();
      await quickAdd(user, drawer, 'amoxycillin');
      await user.type(box(), 'Penicillin{Enter}');
      await waitFor(() => expect(notifyMock.error).toHaveBeenCalledTimes(1));
      expect(box()).toHaveValue('Penicillin');
      expect(within(drawer).queryByTestId('rx-drawer-allergy-band')).toBeNull();
      expect(within(drawer).getAllByTestId('rx-items-row')).toHaveLength(1);
    });

    it('saves an allergy still in the box before the prescription, and holds on its match', async () => {
      const { user, drawer } = await openNewFor();
      await quickAdd(user, drawer, 'amoxycillin');
      await user.type(box(), 'Penicillin');
      await user.dblClick(save());
      await waitFor(() => expect(rowWarning()).not.toBeNull());
      expect(updateAllergies).toHaveBeenCalledTimes(1);
      expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
      await user.click(within(drawer).getByTestId('rx-items-allergy-keep'));
      await user.type(box(), 'Latex');
      await user.dblClick(save());
      await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
      expect(updateAllergies).toHaveBeenCalledTimes(2);
      expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1);
    });

    it('saves no prescription when the allergy in the box could not be saved', async () => {
      const { user, drawer } = await openNewFor();
      await quickAdd(user, drawer, 'flubolt 400');
      await user.type(box(), 'Latex');
      updateAllergies.mockRejectedValueOnce(new Error('offline'));
      await user.click(save());
      await waitFor(() => expect(notifyMock.error).toHaveBeenCalledTimes(1));
      expect(box()).toHaveValue('Latex');
      expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
    });

    it('asks before an allergy still in the box is discarded', async () => {
      const { user, drawer } = await openNewFor();
      await user.type(box(), 'Lat');
      await user.click(within(drawer).getByTestId('rx-drawer-close'));
      expect(await screen.findByTestId('confirm-dialog')).toHaveTextContent(
        'Discard changes?',
      );
    });

    it('reads only for a member who may not edit the patient', async () => {
      renderPrescriptions(url('/create'), { member: DRAFTER, file: allergicFile() });
      const panel = await screen.findByTestId('rx-sidekick-allergies');
      expect(panel).toHaveTextContent('Sulfa drugs');
      expect(within(panel).queryByRole('textbox')).toBeNull();
      expect(within(panel).queryByRole('button')).toBeNull();
    });

    it('reads only on an approved prescription, its matching medicine warned about', async () => {
      resetRxWorld({
        prescriptions: [
          prescriptionRecord({
            status: 'approved',
            items: [prescriptionLine({ medicineName: 'Amoxycillin 500' })],
          }),
        ],
        kits: [],
      });
      renderPrescriptions(url(`/${TEST_PRESCRIPTION_ID}/edit`), {
        member: { role: 'admin' },
        file: patientFile({ patient: patientRecord({ allergies: ['Penicillin'] }) }),
      });
      const panel = await screen.findByTestId('rx-sidekick-allergies');
      expect(panel).toHaveTextContent('Penicillin');
      expect(within(panel).queryByRole('textbox')).toBeNull();
      expect(rowWarning()).toHaveTextContent('Penicillin');
      expect(screen.queryByTestId('rx-items-allergy-keep')).toBeNull();
    });

    it('writes in the folded card too, the typed text kept while it is folded', async () => {
      viewport.tier = 'tablet';
      const { user, drawer } = await openNewFor();
      expect(within(drawer).getByTestId('rx-sidekick-summary')).toHaveTextContent(
        'Allergies not asked yet',
      );
      const toggle = within(drawer).getByTestId('rx-sidekick-toggle');
      await user.click(toggle);
      await user.type(box(), 'Latex');
      await user.click(toggle);
      await user.click(toggle);
      expect(box()).toHaveValue('Latex');
      await user.type(box(), '{Enter}');
      expect(
        await within(drawer).findByTestId('rx-drawer-allergy-band'),
      ).toHaveTextContent('Latex');
      expect(within(drawer).getByTestId('rx-sidekick-summary')).not.toHaveTextContent(
        'Allergies not asked yet',
      );
    });
  });

  describe('the allergies read again at a save (bug 69, PF24)', () => {
    /** Priya's allergies as the server holds them at the save, written by a colleague. */
    const nowOnServer = (...allergies: string[]) => ({
      allergies,
      hasNoKnownAllergies: false,
      updatedAt: '2026-10-03T04:31:00.000Z',
    });
    const save = () => screen.getByTestId('rx-drawer-save');

    it('holds the save on an allergy a colleague wrote meanwhile, and shows it', async () => {
      const { user, drawer } = await openNewFor();
      await quickAdd(user, drawer, 'amoxycillin');
      readAllergies.mockResolvedValue(nowOnServer('Penicillin'));
      await user.dblClick(save());
      expect(await within(drawer).findByTestId('rx-items-allergy')).toHaveTextContent(
        'Penicillin',
      );
      expect(within(drawer).getByTestId('rx-sidekick-allergies')).toHaveTextContent(
        'Penicillin',
      );
      expect(within(drawer).getByTestId('rx-drawer-allergy-band')).toBeVisible();
      expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
      expect(readAllergies).toHaveBeenCalledExactlyOnceWith(TEST_PATIENT_ID);

      // Still unanswered: held at once, nothing to read
      await user.click(save());
      expect(readAllergies).toHaveBeenCalledTimes(1);
      await user.click(within(drawer).getByTestId('rx-items-allergy-keep'));
      await user.dblClick(save());
      await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
      expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1);
      expect(readAllergies).toHaveBeenCalledTimes(2);
    });

    it('lets a removed allergy go: nothing holds the save any more', async () => {
      rxWorld.medicines = [SEPTRAN];
      const { user, drawer } = await openNewFor(allergicFile());
      await quickAdd(user, drawer, 'flubolt 400');
      readAllergies.mockResolvedValue(nowOnServer());
      await user.click(save());
      await waitFor(() =>
        expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1),
      );
    });

    it('writes an allergy in the panel over the save it just read', async () => {
      const { user, drawer } = await openNewFor();
      await quickAdd(user, drawer, 'amoxycillin');
      readAllergies.mockResolvedValue(nowOnServer('Penicillin'));
      await user.click(save());
      await within(drawer).findByTestId('rx-items-allergy');
      await user.type(screen.getByTestId('rx-sidekick-allergy-input'), 'Latex{Enter}');
      await waitFor(() => expect(updateAllergies).toHaveBeenCalledTimes(1));
      expect(updateAllergies.mock.lastCall?.[0]).toMatchObject({
        record: { updatedAt: nowOnServer().updatedAt },
        allergies: { state: 'listed', items: ['Penicillin', 'Latex'] },
      });
    });

    it('goes on with the list on screen when the read fails', async () => {
      const { user, drawer } = await openNewFor();
      await quickAdd(user, drawer, 'amoxycillin');
      await user.click(save());
      await waitFor(() =>
        expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1),
      );
      expect(readAllergies).toHaveBeenCalledTimes(1);
      expect(notifyMock.error).not.toHaveBeenCalled();
    });

    it('waits a few seconds at most for a read that never answers', async () => {
      const { user, drawer } = await openNewFor();
      await quickAdd(user, drawer, 'amoxycillin');
      readAllergies.mockReturnValue(new Promise(() => undefined));
      await user.click(save());
      expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
      await waitFor(
        () => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1),
        {
          timeout: 4000,
        },
      );
    });

    it('reads nothing without a medicine, after an allergy just saved, or for a member who may not see them', async () => {
      const { user, drawer, unmount } = await openNewFor();
      await user.click(save());
      expect(notifyMock.warning).toHaveBeenCalledWith('Add a medicine');
      await quickAdd(user, drawer, 'amoxycillin');
      await user.type(screen.getByTestId('rx-sidekick-allergy-input'), 'Latex');
      await user.click(save());
      await waitFor(() =>
        expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1),
      );
      unmount();

      const hidden = await openNewFor(
        patientFile({ patient: patientRecord({ allergies: null }) }),
      );
      await quickAdd(hidden.user, hidden.drawer, 'amoxycillin');
      await hidden.user.click(save());
      await waitFor(() =>
        expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(2),
      );
      expect(readAllergies).not.toHaveBeenCalled();
    });
  });

  describe('one guard for every way to save (bug 69, review)', () => {
    const AS_READ = {
      allergies: [] as string[],
      hasNoKnownAllergies: false,
      updatedAt: patientRecord().updatedAt,
    };
    const box = () => screen.getByTestId('rx-sidekick-allergy-input');
    const save = () => screen.getByTestId('rx-drawer-save');
    const rowWarning = () => screen.findByTestId('rx-items-allergy');
    /** The next call of `mock` waits until it is let go, with what it would have answered. */
    function holdNext(mock: typeof readAllergies, answer: (vars: never) => unknown) {
      let letGo: (() => void) | undefined;
      mock.mockImplementationOnce(
        (vars: never) =>
          new Promise((resolve) => {
            letGo = () => resolve(answer(vars));
          }),
      );
      return async () => {
        await waitFor(() => expect(letGo).toBeDefined());
        await act(async () => letGo?.());
      };
    }
    const written = ({
      record,
      allergies,
    }: {
      record: PatientRecord;
      allergies: PatientAllergies;
    }) => ({
      ...record,
      allergies: [...allergyItemsOf(allergies)],
      updatedAt: new Date(Date.parse(record.updatedAt) + 60_000).toISOString(),
    });

    async function openWithAmoxycillin() {
      const view = await openNewFor();
      await quickAdd(view.user, view.drawer, 'amoxycillin');
      return view;
    }

    it('holds on an allergy added while the save reads them again', async () => {
      const { user } = await openWithAmoxycillin();
      const answer = holdNext(readAllergies, () => AS_READ);
      await user.click(save());
      await user.type(box(), 'Penicillin{Enter}');
      await answer();
      expect(await rowWarning()).toHaveTextContent('Penicillin');
      expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
    });

    const FINISH = ['Finish the allergy, then save again.', { id: 'rx-allergy-held' }];

    it.each(['Peni', 'Penicillin'])(
      'stops on "%s" typed after the press, stores nothing and keeps the text; the next press saves it',
      async (typed) => {
        const { user } = await openWithAmoxycillin();
        const answer = holdNext(readAllergies, () => AS_READ);
        await user.click(save());
        await user.type(box(), typed);
        // However long the typing pauses
        await new Promise((resolve) => setTimeout(resolve, 900));
        await answer();
        await waitFor(() =>
          expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(...FINISH),
        );
        expect(updateAllergies).not.toHaveBeenCalled();
        expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
        expect(box()).toHaveValue(typed);
        expect(box()).toHaveFocus();

        const rest = 'Penicillin'.slice(typed.length);
        if (rest) await user.type(box(), rest);
        await user.click(save());
        expect(await rowWarning()).toHaveTextContent('Penicillin');
        expect(updateAllergies).toHaveBeenCalledTimes(1);
        expect(updateAllergies.mock.lastCall?.[0]).toMatchObject({
          allergies: { items: ['Penicillin'] },
        });
        expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
      },
    );

    it('stops on text typed while the one before the press is being saved', async () => {
      const { user } = await openWithAmoxycillin();
      await user.type(box(), 'Latex');
      const answer = holdNext(updateAllergies, written as never);
      await user.click(save());
      await user.type(box(), 'Peni');
      await answer();
      await waitFor(() => expect(notifyMock.warning).toHaveBeenCalledWith(...FINISH));
      expect(updateAllergies).toHaveBeenCalledTimes(1);
      expect(box()).toHaveValue('Peni');
      expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
    });

    it.each(['before', 'after'])(
      'never stores a word an input method is composing, begun %s the press',
      async (begun) => {
        const { user } = await openWithAmoxycillin();
        const compose = () => {
          act(() => box().focus());
          fireEvent.compositionStart(box());
          fireEvent.input(box(), { target: { value: 'ペニ' }, isComposing: true });
        };
        const answer =
          begun === 'after' ? holdNext(readAllergies, () => AS_READ) : undefined;
        if (begun === 'before') compose();
        fireEvent.click(save());
        if (begun === 'after') compose();
        await answer?.();
        await waitFor(() => expect(notifyMock.warning).toHaveBeenCalledWith(...FINISH));
        expect(updateAllergies).not.toHaveBeenCalled();
        expect(rxServerApi.createPrescription).not.toHaveBeenCalled();

        fireEvent.input(box(), { target: { value: 'ペニシリン' }, isComposing: true });
        fireEvent.compositionEnd(box());
        await user.click(save());
        await waitFor(() =>
          expect(updateAllergies.mock.lastCall?.[0]).toMatchObject({
            allergies: { items: ['ペニシリン'] },
          }),
        );
      },
    );

    it('sends nothing once the drawer is gone', async () => {
      const { user, unmount } = await openWithAmoxycillin();
      const answer = holdNext(readAllergies, () => AS_READ);
      await user.click(save());
      unmount();
      await answer();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
      // Read over another patient's file by then: it names whose.
      expect(notifyMock.error).toHaveBeenCalledExactlyOnceWith(
        `Prescription for ${fsi('Priya Shah')} not saved`,
        { id: 'rx-allergy-held' },
      );
    });

    it.each(['folded away', 'left'])(
      'takes the text as typed once the box it was composed in is %s',
      async (how) => {
        viewport.tier = 'tablet';
        const { user, drawer } = await openWithAmoxycillin();
        const toggle = within(drawer).getByTestId('rx-sidekick-toggle');
        await user.click(toggle);
        act(() => box().focus());
        fireEvent.compositionStart(box());
        fireEvent.input(box(), { target: { value: 'Latex' }, isComposing: true });
        // No compositionEnd: some input methods never send it here
        if (how === 'left') act(() => box().blur());
        else fireEvent.click(toggle);
        fireEvent.click(save());
        await waitFor(() => expect(updateAllergies).toHaveBeenCalledTimes(1));
        expect(updateAllergies.mock.lastCall?.[0]).toMatchObject({
          allergies: { items: ['Latex'] },
        });
      },
    );

    it('takes no allergy once the prescription is on its way', async () => {
      const { user } = await openWithAmoxycillin();
      rxServerApi.createPrescription.mockImplementationOnce(
        () => new Promise(() => undefined),
      );
      await user.click(save());
      await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalled());
      expect(box()).toBeDisabled();
    });

    describe('the failure toast’s Retry', () => {
      /** A save cut off, and its toast's Retry. */
      async function failOnce() {
        const view = await openWithAmoxycillin();
        rxServerApi.createPrescription.mockRejectedValueOnce(
          new TypeError('Failed to fetch'),
        );
        await view.user.click(save());
        await waitFor(() => expect(notifyMock.error).toHaveBeenCalledTimes(1));
        const [, options] = notifyMock.error.mock.calls[0] as [
          string,
          { action: { onClick: () => void } },
        ];
        rxServerApi.createPrescription.mockClear();
        return { ...view, retry: () => act(async () => options.action.onClick()) };
      }

      it('holds on an allergy a colleague wrote since', async () => {
        const { retry } = await failOnce();
        readAllergies.mockResolvedValue({
          ...AS_READ,
          allergies: ['Penicillin'],
          updatedAt: '2026-10-03T04:31:00.000Z',
        });
        await retry();
        expect(await rowWarning()).toHaveTextContent('Penicillin');
        // And on the unanswered row
        await retry();
        expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
      });

      it('saves an allergy typed since first, and holds on it', async () => {
        const { user, retry } = await failOnce();
        await user.type(box(), 'Penicillin');
        await retry();
        expect(await rowWarning()).toHaveTextContent('Penicillin');
        expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
      });

      it('saves once nothing holds it', async () => {
        const { retry } = await failOnce();
        await retry();
        await waitFor(() =>
          expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1),
        );
      });
    });

    it.each(['rx-drawer-save', 'rx-drawer-save-and-add'])(
      'says once that unreadable medicines could not be checked, then lets %s through',
      async (button) => {
        rxServerApi.listRxMedicines.mockRejectedValueOnce(
          new TypeError('Failed to fetch'),
        );
        const { user, drawer } = await openNewFor(allergicFile());
        await quickAdd(user, drawer, 'septran bd');
        await waitFor(() => expect(rxServerApi.listRxMedicines).toHaveBeenCalled());
        await user.click(screen.getByTestId(button));
        await waitFor(() =>
          expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(
            'Not saved yet: what is in the medicines could not be checked against the patient’s allergies. Save again to go on.',
            { id: 'rx-allergy-held' },
          ),
        );
        expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
        await user.click(screen.getByTestId(button));
        await waitFor(() =>
          expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1),
        );
        expect(notifyMock.warning).toHaveBeenCalledTimes(1);
      },
    );
  });

  it('says when a kit handed over is gone, and starts blank (review)', async () => {
    renderPrescriptions(url('/create?kit=rxk_gone0000000000000000'), {
      member: { role: 'admin' },
    });
    const drawer = await screen.findByTestId('rx-drawer');
    expect(within(drawer).getByTestId('rx-drawer-badges')).toHaveTextContent(
      '0 medicines',
    );
    expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(
      'That kit could not be opened. Add the medicines here.',
      { id: 'rx-start-kit' },
    );
  });

  it('starts with 30 medicines at most, and says how many were left out (review)', async () => {
    const items = Array.from({ length: 29 }, (_, index) =>
      prescriptionLine({ medicineName: `Medicine ${'x'.repeat(index + 1)}` }),
    );
    resetRxWorld({ prescriptions: [], kits: [{ ...HAIR_FALL, items }] });
    const named = encodeURIComponent(JSON.stringify(['One', 'Two', 'Three']));
    renderPrescriptions(url(`/create?kit=${HAIR_FALL.id}&medicines=${named}`), {
      member: { role: 'admin' },
    });
    const drawer = await screen.findByTestId('rx-drawer');
    expect(within(drawer).getByTestId('rx-drawer-badges')).toHaveTextContent(
      '30 medicines',
    );
    expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(
      '30 medicines is the most one prescription holds. 2 were not added.',
      { id: 'rx-limit' },
    );
  });

  it('opens on a kit handed over by the visit, its matching line warned about and held (PF22)', async () => {
    resetRxWorld({
      prescriptions: [],
      kits: [
        {
          ...HAIR_FALL,
          items: [prescriptionLine({ medicineName: 'Septran DS' }), prescriptionLine()],
        },
      ],
    });
    rxWorld.medicines = [SEPTRAN];
    const user = userEvent.setup();
    renderPrescriptions(url(`/create?kit=${HAIR_FALL.id}`), {
      member: { role: 'admin' },
      file: allergicFile(),
    });
    const drawer = await screen.findByTestId('rx-drawer');
    expect(within(drawer).getAllByTestId('rx-items-row')).toHaveLength(2);
    expect(await within(drawer).findByTestId('rx-items-allergy')).toHaveTextContent(
      'Sulfa drugs',
    );
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
    await user.click(within(drawer).getByTestId('rx-items-allergy-keep'));
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
  });

  it('saves nothing for an allergic patient while the store is still being read (PF22)', async () => {
    rxServerApi.listRxMedicines.mockImplementationOnce(
      () => new Promise(() => undefined),
    );
    const { user, drawer } = await openNewFor(allergicFile());
    // The quick line waits for the medicines; a kit's lines are in at once
    await user.click(
      within(drawer).getByTestId(`rx-drawer-quick-fill-kit-${HAIR_FALL.id}`),
    );
    expect(within(drawer).getByTestId('rx-drawer-badges')).toHaveTextContent(
      '2 medicines',
    );
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    expect(notifyMock.info).toHaveBeenCalledWith(
      'Still reading the medicines to check the allergies. Try again in a moment.',
    );
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
  });

  it('shows what changed since the last prescription and continues a stopped medicine', async () => {
    const { user, drawer } = await openNew();
    const sidekick = within(drawer).getByTestId('rx-sidekick');
    expect(sidekick).toHaveAttribute('data-layout', 'column');
    expect(within(sidekick).getByTestId('rx-sidekick-allergies')).toHaveTextContent(
      'Not asked yet',
    );
    const since = within(sidekick).getByTestId('rx-sidekick-since');
    expect(since).toHaveTextContent(`Since Rx ${fsi('#500')} · ${fsi('1 Oct')}`);
    const changes = () =>
      within(since)
        .queryAllByTestId('rx-sidekick-change')
        .map((change) => change.dataset.kind);
    expect(changes()).toEqual(['stopped']);

    await user.click(within(since).getByTestId('rx-sidekick-continue'));

    expect(notifyMock.success).toHaveBeenCalledWith(`${fsi('Flubolt 400')} continued`);
    expect(changes()).toEqual([]);
    expect(within(since).getByTestId('rx-sidekick-unchanged')).toHaveTextContent(
      '1 unchanged · Flubolt 400',
    );
    expect(within(sidekick).getByTestId('rx-sidekick-reads-line')).toHaveTextContent(
      'Flubolt 4001 at night · After meal · 8 in all',
    );
  });

  it('folds the sidekick into a card below xl, its summary first', async () => {
    viewport.tier = 'tablet';
    const { user, drawer } = await openNewFor(allergicFile());
    const sidekick = within(drawer).getByTestId('rx-sidekick');
    expect(sidekick).toHaveAttribute('data-layout', 'card');
    const toggle = within(sidekick).getByTestId('rx-sidekick-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(sidekick).getByTestId('rx-sidekick-summary')).toHaveTextContent(
      '1 change since Rx #500',
    );
    expect(within(sidekick).queryByTestId('rx-sidekick-since')).toBeNull();
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(sidekick).getByTestId('rx-sidekick-since')).toBeVisible();
  });

  it('has no axe violations with the Pad, the band and the sidekick open', async () => {
    rxWorld.medicines = [SEPTRAN];
    const { user, drawer, baseElement } = await openNewFor(allergicFile());
    await user.click(within(drawer).getByTestId('rx-pad-toggle'));
    await user.paste('septran bd 5d');
    await within(drawer).findByTestId('rx-pad-line-allergy');
    expect(await axeForDialog(baseElement)).toHaveNoViolations();
  });
});

describe('a store medicine removed since it was written (bug 97)', () => {
  const KETO = {
    id: 'med_ketoshampoo00000000000',
    name: 'Keto Shampoo',
    composition: null,
    stock: 5,
  };
  /** A medicine the store removed: its id is in the old line, not in the store any more. */
  const GONE_ID = 'med_gonecream0000000000000';
  const goneLine = () =>
    prescriptionLine({
      medicineId: GONE_ID,
      medicineName: 'Gone Cream',
      remarks: 'Thin layer',
    });
  const ketoLine = () =>
    prescriptionLine({ medicineId: KETO.id, medicineName: KETO.name });
  const sources = (drawer: HTMLElement) =>
    within(drawer)
      .getAllByTestId('rx-items-medicine')
      .map((trigger) => trigger.dataset.source);
  const updatedIds = () =>
    rxServerApi.updatePrescription.mock.lastCall?.[0].fields.items.map(
      (item) => item.medicineId,
    );
  afterEach(() => {
    storeRead.cutShort = false;
  });

  it('keeps a medicine added after the store was read linked: the server is asked first', async () => {
    resetRxWorld({
      prescriptions: [prescriptionRecord({ items: [ketoLine()] })],
      medicines: [KETO],
    });
    // The drawer's copy of the store was read before Keto was added
    rxServerApi.listRxMedicines.mockResolvedValueOnce([]);
    const { user, drawer } = await openEdit();
    await waitFor(() => expect(fetchMedicine).toHaveBeenCalledWith(KETO.id));
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() => expect(rxServerApi.updatePrescription).toHaveBeenCalledTimes(1));
    expect(updatedIds()).toEqual([KETO.id]);
    expect(sources(drawer)).not.toContain('outside');
  });

  it('decides nothing on a store read cut short at the page cap', async () => {
    storeRead.cutShort = true;
    resetRxWorld({
      prescriptions: [prescriptionRecord({ items: [goneLine()] })],
      medicines: [KETO],
    });
    const { user, drawer } = await openEdit();
    await waitFor(() => expect(rxServerApi.listRxMedicines).toHaveBeenCalled());
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() => expect(rxServerApi.updatePrescription).toHaveBeenCalledTimes(1));
    expect(fetchMedicine).not.toHaveBeenCalled();
    expect(updatedIds()).toEqual([GONE_ID]);
  });

  it('leaves a draft it turned Outside unchanged: an edit undone asks nothing on close', async () => {
    resetRxWorld({
      prescriptions: [prescriptionRecord({ items: [goneLine(), ketoLine()] })],
      medicines: [KETO],
    });
    const { user, drawer, router } = await openEdit();
    await waitFor(() => expect(sources(drawer)).toEqual(['outside', 'stocked']));
    await user.click(within(drawer).getByTestId('rx-drawer-step-notes-trigger'));
    const advice = within(drawer).getByTestId('rx-drawer-advice');
    await user.type(advice, 'x');
    await user.type(advice, '{Backspace}');
    await user.click(within(drawer).getByTestId('rx-drawer-close'));
    await waitFor(() => expect(router.state.location.pathname).toBe(url('')));
    expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  });

  it('Repeat last Rx turns the removed medicine Outside and keeps the live one linked', async () => {
    resetRxWorld({
      prescriptions: [
        prescriptionRecord({ status: 'approved', items: [goneLine(), ketoLine()] }),
      ],
      medicines: [KETO],
    });
    const { user, drawer } = await openNew();
    await waitFor(() => expect(rxServerApi.listRxMedicines).toHaveBeenCalled());
    await user.click(within(drawer).getByTestId('rx-drawer-quick-fill-repeat'));
    await waitFor(() => expect(sources(drawer)).toEqual(['outside', 'stocked']));
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
    const items = rxServerApi.createPrescription.mock.lastCall?.[0].fields.items;
    expect(items?.[0]).toMatchObject({
      medicineId: null,
      medicineName: 'Gone Cream',
      doseNight: 1,
      remarks: 'Thin layer',
    });
    expect(items?.[1]).toMatchObject({ medicineId: KETO.id });
  });

  it('a kit with a removed medicine adds it as Outside', async () => {
    resetRxWorld({
      prescriptions: [],
      medicines: [KETO],
      kits: [{ ...HAIR_FALL, items: [goneLine()] }],
    });
    const { user, drawer } = await openNew();
    await waitFor(() => expect(rxServerApi.listRxMedicines).toHaveBeenCalled());
    await user.click(
      within(drawer).getByTestId(`rx-drawer-quick-fill-kit-${HAIR_FALL.id}`),
    );
    await waitFor(() => expect(sources(drawer)).toEqual(['outside']));
  });

  it('opens a draft holding a removed medicine with that line Outside, and saves it so', async () => {
    resetRxWorld({
      prescriptions: [prescriptionRecord({ items: [goneLine(), ketoLine()] })],
      medicines: [KETO],
    });
    const { user, drawer } = await openEdit();
    await waitFor(() => expect(sources(drawer)).toEqual(['outside', 'stocked']));
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() => expect(rxServerApi.updatePrescription).toHaveBeenCalledTimes(1));
    expect(
      rxServerApi.updatePrescription.mock.lastCall?.[0].fields.items.map(
        (item) => item.medicineId,
      ),
    ).toEqual([null, KETO.id]);
  });

  it('decides nothing while the store is still being read (slow internet)', async () => {
    resetRxWorld({
      prescriptions: [prescriptionRecord({ items: [goneLine()] })],
      medicines: [KETO],
    });
    let answer: (() => void) | undefined;
    rxServerApi.listRxMedicines.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(structuredClone(rxWorld.medicines));
        }),
    );
    const { drawer } = await openEdit();
    await waitFor(() => expect(answer).toBeDefined());
    expect(sources(drawer)).toEqual(['store']);
    await act(async () => answer?.());
    await waitFor(() => expect(sources(drawer)).toEqual(['outside']));
  });

  it('turns a medicine removed while the drawer is open Outside once the store is read again', async () => {
    resetRxWorld({
      prescriptions: [prescriptionRecord({ items: [ketoLine()] })],
      medicines: [KETO],
    });
    const { drawer, queryClient } = await openEdit();
    await waitFor(() => expect(sources(drawer)).toEqual(['stocked']));
    rxWorld.medicines = [];
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(sources(drawer)).toEqual(['outside']));
    expect(within(drawer).getByTestId('rx-items-medicine')).toHaveTextContent(
      'Keto Shampoo',
    );
  });

  describe('a removed medicine the store restores while the drawer is open (review M1)', () => {
    const GONE = { id: GONE_ID, name: 'Gone Cream', composition: null, stock: 4 };
    /** The first line's medicine switched to the store's, from its picker's footer. */
    const linkToStore = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getAllByTestId('rx-items-medicine')[0] as HTMLElement);
      await user.click(await screen.findByTestId('rx-items-medicine-to-store'));
    };

    it('links it again once the store lists it, and saves it linked', async () => {
      resetRxWorld({
        prescriptions: [prescriptionRecord({ items: [goneLine()] })],
        medicines: [KETO],
      });
      const { user, drawer, queryClient } = await openEdit();
      await waitFor(() => expect(sources(drawer)).toEqual(['outside']));
      rxWorld.medicines = [KETO, GONE];
      await act(() => queryClient.invalidateQueries());
      await linkToStore(user);
      await waitFor(() => expect(sources(drawer)).toEqual(['stocked']));
      // Nothing turns it back: the store lists it
      await act(() => queryClient.invalidateQueries());
      expect(sources(drawer)).toEqual(['stocked']);
      await user.click(within(drawer).getByTestId('rx-drawer-save'));
      await waitFor(() =>
        expect(rxServerApi.updatePrescription).toHaveBeenCalledTimes(1),
      );
      expect(updatedIds()).toEqual([GONE_ID]);
    });

    it('never unlinks a line the member links after the answer, even on a read cut short', async () => {
      resetRxWorld({
        prescriptions: [prescriptionRecord({ items: [goneLine()] })],
        medicines: [KETO],
      });
      const { user, drawer, queryClient } = await openEdit();
      await waitFor(() => expect(sources(drawer)).toEqual(['outside']));
      // Restored; the store's next read stops at the page cap: it proves nothing either way
      storeRead.cutShort = true;
      rxWorld.medicines = [KETO, GONE];
      await act(() => queryClient.invalidateQueries());
      await linkToStore(user);
      await waitFor(() => expect(sources(drawer)).toEqual(['stocked']));
      await user.click(within(drawer).getByTestId('rx-drawer-save'));
      await waitFor(() =>
        expect(rxServerApi.updatePrescription).toHaveBeenCalledTimes(1),
      );
      expect(updatedIds()).toEqual([GONE_ID]);
    });

    it('asks again for a later copy of a medicine once answered gone, and unlinks that copy too', async () => {
      resetRxWorld({
        prescriptions: [prescriptionRecord({ status: 'approved', items: [goneLine()] })],
        medicines: [KETO],
        // The kit's line names the same medicine as printed on its pack
        kits: [
          {
            ...HAIR_FALL,
            items: [
              prescriptionLine({ medicineId: GONE_ID, medicineName: 'Gone Cream 30g' }),
            ],
          },
        ],
      });
      const { user, drawer } = await openNew();
      await waitFor(() => expect(rxServerApi.listRxMedicines).toHaveBeenCalled());
      await user.click(within(drawer).getByTestId('rx-drawer-quick-fill-repeat'));
      await waitFor(() => expect(sources(drawer)).toEqual(['outside']));
      await user.click(
        within(drawer).getByTestId(`rx-drawer-quick-fill-kit-${HAIR_FALL.id}`),
      );
      await waitFor(() => expect(sources(drawer)).toEqual(['outside', 'outside']));
    });
  });

  it('keeps the line linked for a member who may not read the store', async () => {
    resetRxWorld({
      prescriptions: [prescriptionRecord({ status: 'approved', items: [goneLine()] })],
      medicines: [KETO],
    });
    const { user, drawer } = await openNew(DRAFTER);
    await user.click(within(drawer).getByTestId('rx-drawer-quick-fill-repeat'));
    await waitFor(() => expect(sources(drawer)).toEqual(['store']));
  });
});

describe('the Rx Pad’s lines at save and close (bug 158)', () => {
  const GLYCOLAC = {
    id: 'med_glycolac000000000000',
    name: 'Glycolac Cream',
    composition: null,
    stock: 4,
  };
  const SEPTRAN = {
    id: 'med_septran0000000000000000',
    name: 'Septran DS',
    composition: 'Sulfamethoxazole 800 mg + Trimethoprim 160 mg',
    stock: 6,
  };
  const PAD = 'glyco 1-0-1 af 10d\nkojic gel face\nsept bd\n0-0-1';

  async function openWithPad(file = patientFile(), text = PAD, { line = true } = {}) {
    rxWorld.medicines = [GLYCOLAC, SEPTRAN];
    const user = userEvent.setup();
    const view = renderPrescriptions(url('/create'), { member: { role: 'admin' }, file });
    const drawer = await screen.findByTestId('rx-drawer');
    await waitFor(() => expect(rxServerApi.listRxMedicines).toHaveBeenCalled());
    if (line) {
      await user.type(
        within(drawer).getByRole('combobox', { name: 'Quick add' }),
        'flubolt',
      );
      await user.keyboard('{Enter}');
    }
    await user.click(within(drawer).getByTestId('rx-pad-toggle'));
    const pad = within(drawer).getByRole('textbox', { name: 'Rx Pad' });
    await waitFor(() => expect(pad).toHaveFocus());
    if (text) await user.paste(text);
    return { ...view, user, drawer, pad };
  }
  const savedNames = () =>
    rxServerApi.createPrescription.mock.lastCall?.[0].fields.items.map(
      (item) => item.medicineName,
    );

  it('asks before Save & approve, names the unreadable line, and adds and saves once', async () => {
    const { user, drawer, pad } = await openWithPad();
    const save = within(drawer).getByTestId('rx-drawer-save');
    await user.dblClick(save);
    const dialogs = await screen.findAllByTestId('rx-pad-hold');
    expect(dialogs).toHaveLength(1);
    const dialog = dialogs[0] as HTMLElement;
    expect(dialog).toHaveTextContent('3 medicines in the Pad are not added yet');
    expect(within(dialog).getByTestId('rx-pad-hold-unreadable')).toHaveTextContent(
      '0-0-1',
    );
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();

    await user.dblClick(within(dialog).getByTestId('rx-pad-hold-add'));
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
    expect(savedNames()).toEqual([
      'Flubolt 400',
      'Glycolac Cream',
      'Kojic Gel',
      'Septran DS',
    ]);
    expect(notifyMock.success).toHaveBeenCalledWith('3 medicines added');
    await waitFor(() => expect(rxServerApi.approvePrescription).toHaveBeenCalledTimes(1));
    expect(rxWorld.prescriptions.filter((rx) => rx.seq > 500)).toHaveLength(1);
    expect(pad).not.toBeInTheDocument();
  });

  it('saves without the Pad’s lines when asked to', async () => {
    const { user, drawer } = await openWithPad();
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await user.click(await screen.findByTestId('rx-pad-hold-without'));
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
    expect(savedNames()).toEqual(['Flubolt 400']);
  });

  it('goes back to writing from the question: nothing is saved, the Pad kept', async () => {
    const { user, drawer, pad } = await openWithPad();
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await screen.findByTestId('rx-pad-hold');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('rx-pad-hold')).toBeNull());
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
    expect(pad).toHaveValue(PAD);
  });

  it('asks for Save & sell too', async () => {
    const { user, drawer } = await openWithPad();
    await user.click(within(drawer).getByTestId('rx-drawer-save-and-add'));
    expect(await screen.findByTestId('rx-pad-hold')).toBeVisible();
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
  });

  it('names Pad lines that cannot be read — never dropped silently', async () => {
    const { user, drawer } = await openWithPad(patientFile(), '0-0-1 af');
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    const dialog = await screen.findByTestId('rx-pad-hold');
    expect(within(dialog).getByTestId('rx-pad-hold-unreadable')).toHaveTextContent(
      '0-0-1 af',
    );
    expect(within(dialog).queryByTestId('rx-pad-hold-add')).toBeNull();
    await user.click(within(dialog).getByTestId('rx-pad-hold-without'));
    await waitFor(() => expect(savedNames()).toEqual(['Flubolt 400']));
  });

  it('saves at once with an empty Pad', async () => {
    const { user, drawer } = await openWithPad(patientFile(), '');
    await user.type(within(drawer).getByRole('textbox', { name: 'Rx Pad' }), '   ');
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('rx-pad-hold')).toBeNull();
  });

  it('checks the Pad’s lines against the allergies when they are added and saved', async () => {
    const { user, drawer } = await openWithPad(
      patientFile({ patient: patientRecord({ allergies: ['Sulfa drugs'] }) }),
    );
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await user.click(await screen.findByTestId('rx-pad-hold-add'));
    await waitFor(() =>
      expect(notifyMock.warning).toHaveBeenCalledWith(
        `${fsi('Septran DS')} matches an allergy — keep it or remove it first`,
        { id: 'rx-allergy-held' },
      ),
    );
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
    expect(within(drawer).getAllByTestId('rx-items-row')).toHaveLength(4);
  });

  it('asks about a Pad alone, not “Add a medicine”, and adds and saves its lines', async () => {
    const { user, drawer } = await openWithPad(patientFile(), 'glyco 1-0-1', {
      line: false,
    });
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await user.click(await screen.findByTestId('rx-pad-hold-add'));
    await waitFor(() => expect(savedNames()).toEqual(['Glycolac Cream']));
    expect(notifyMock.warning).not.toHaveBeenCalledWith('Add a medicine');
  });

  it('“Save without them” with no other medicine asks for one', async () => {
    const { user, drawer } = await openWithPad(patientFile(), 'glyco 1-0-1', {
      line: false,
    });
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await user.click(await screen.findByTestId('rx-pad-hold-without'));
    await waitFor(() =>
      expect(notifyMock.warning).toHaveBeenCalledWith('Add a medicine'),
    );
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
  });

  it('asks after the allergy check, and not again for the same Pad once answered', async () => {
    const { user, drawer } = await openWithPad(
      patientFile({ patient: patientRecord({ allergies: ['Sulfa drugs'] }) }),
      'glyco 1-0-1',
      { line: false },
    );
    await user.type(
      within(drawer).getByRole('combobox', { name: 'Quick add' }),
      'septran',
    );
    await user.keyboard('{Enter}');
    const save = within(drawer).getByTestId('rx-drawer-save');
    // The allergy holds the save before the Pad is asked about: one thing at a time
    await user.click(save);
    await waitFor(() =>
      expect(notifyMock.warning).toHaveBeenCalledWith(
        `${fsi('Septran DS')} matches an allergy — keep it or remove it first`,
        { id: 'rx-allergy-held' },
      ),
    );
    expect(screen.queryByTestId('rx-pad-hold')).toBeNull();
    await user.click(within(drawer).getByTestId('rx-items-allergy-keep'));
    rxServerApi.createPrescription.mockRejectedValueOnce(
      new TypeError('Failed to fetch'),
    );
    await user.click(save);
    await user.click(await screen.findByTestId('rx-pad-hold-without'));
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
    // Saved again with the same Pad: answered already, it goes on without the question
    await user.click(save);
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('rx-pad-hold')).toBeNull();
    expect(savedNames()).toEqual(['Septran DS']);
  });

  it('says the Pad lines past the ones it reads', async () => {
    const many = Array.from({ length: 32 }, () => 'glyco 1-0-1').join('\n');
    const { user, drawer } = await openWithPad(patientFile(), many, { line: false });
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    const dialog = await screen.findByTestId('rx-pad-hold');
    expect(within(dialog).getByTestId('rx-pad-hold-unread')).toHaveTextContent(
      '2 more lines, past the first 30, are not read and not added.',
    );
  });

  it('puts a refused Pad line’s error on its own row after “Add and save”', async () => {
    rxServerApi.createPrescription.mockRejectedValueOnce(
      new HttpError('Invalid', 400, '/app/patients/…/prescriptions', 'POST', {
        error: {
          type: 'validation_error',
          errors: [{ field: 'items.1.dose_morning', message: 'Too big' }],
        },
      }),
    );
    const { user, drawer } = await openWithPad(patientFile(), 'glyco 1-0-1');
    await user.click(within(drawer).getByTestId('rx-drawer-save'));
    await user.click(await screen.findByTestId('rx-pad-hold-add'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        expect.stringMatching(
          new RegExp(`^${fsi('Glycolac Cream')} · Dose.* was not accepted`),
        ),
      ),
    );
  });

  it('asks “Discard changes?” on Cancel or × while the Pad holds text — open or closed', async () => {
    // No medicine written: the Pad alone makes the drawer hold changes
    const { user, drawer } = await openWithPad(patientFile(), 'kojic gel face', {
      line: false,
    });
    // The Pad's own × only folds it: its text is still there
    await user.click(within(drawer).getByTestId('rx-pad-close'));
    expect(within(drawer).queryByTestId('rx-pad')).toBeNull();
    await user.click(within(drawer).getByTestId('rx-drawer-close'));
    expect(await screen.findByTestId('confirm-dialog')).toHaveTextContent(
      'Discard changes?',
    );
    await user.click(screen.getByTestId('confirm-cancel'));
    await user.click(within(drawer).getByTestId('rx-pad-toggle'));
    expect(within(drawer).getByRole('textbox', { name: 'Rx Pad' })).toHaveValue(
      'kojic gel face',
    );
  });

  it.each([
    ['Cancel', 'rx-drawer-dismiss'],
    ['×', 'rx-drawer-close'],
  ])(
    'asks “Discard changes?” on %s while the Pad is open and holds text',
    async (_exit, exitId) => {
      const { user, drawer, pad } = await openWithPad(patientFile(), 'kojic gel face', {
        line: false,
      });
      expect(within(drawer).getByTestId('rx-pad')).toBeInTheDocument();
      await user.click(within(drawer).getByTestId(exitId));
      expect(await screen.findByTestId('confirm-dialog')).toHaveTextContent(
        'Discard changes?',
      );
      await user.click(screen.getByTestId('confirm-cancel'));
      expect(screen.getByTestId('rx-drawer')).toBeInTheDocument();
      expect(pad).toHaveValue('kojic gel face');
    },
  );

  it('asks “Discard changes?” on Cancel while the Pad is folded and holds text', async () => {
    const { user, drawer } = await openWithPad(patientFile(), 'kojic gel face', {
      line: false,
    });
    await user.click(within(drawer).getByTestId('rx-pad-close'));
    expect(within(drawer).queryByTestId('rx-pad')).toBeNull();
    await user.click(within(drawer).getByTestId('rx-drawer-dismiss'));
    expect(await screen.findByTestId('confirm-dialog')).toHaveTextContent(
      'Discard changes?',
    );
    await user.click(screen.getByTestId('confirm-cancel'));
    await user.click(within(drawer).getByTestId('rx-pad-toggle'));
    expect(within(drawer).getByRole('textbox', { name: 'Rx Pad' })).toHaveValue(
      'kojic gel face',
    );
  });

  it('starts with an empty Pad after a reload — its text is never kept', async () => {
    const storedValues = () =>
      [localStorage, sessionStorage].flatMap((storage) =>
        Object.keys(storage).map((key) => storage.getItem(key) ?? ''),
      );
    const kept = { local: localStorage.length, session: sessionStorage.length };
    const { unmount } = await openWithPad(patientFile(), 'kojic gel face', {
      line: false,
    });
    expect(storedValues().some((value) => value.includes('kojic gel face'))).toBe(false);
    unmount();
    // A fresh render (new QueryClient, new router) stands in for the reload
    const user = userEvent.setup();
    renderPrescriptions(url('/create'), {
      member: { role: 'admin' },
      file: patientFile(),
    });
    const drawer = await screen.findByTestId('rx-drawer');
    await user.click(within(drawer).getByTestId('rx-pad-toggle'));
    expect(within(drawer).getByRole('textbox', { name: 'Rx Pad' })).toHaveValue('');
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
    expect(localStorage).toHaveLength(kept.local);
    expect(sessionStorage).toHaveLength(kept.session);
    expect(storedValues().some((value) => value.includes('kojic gel face'))).toBe(false);
  });
});
