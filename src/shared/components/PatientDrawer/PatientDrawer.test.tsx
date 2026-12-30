import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Role } from '@/shared/api/app/app-schema.ts';
import { fetchContact, findContactsByPhone } from '@/shared/api/app/contacts-api.ts';
import type {
  Contact,
  ContactProfile,
  ContactSummary,
} from '@/shared/api/app/contacts-contracts.ts';
import { fetchLead } from '@/shared/api/app/leads-api.ts';
import type { LeadRecord } from '@/shared/api/app/leads-contracts.ts';
import { attachPatientImage } from '@/shared/api/app/patient-images-api.ts';
import {
  createPatient,
  fetchPatient,
  restorePatient,
  updatePatient,
} from '@/shared/api/app/patients-api.ts';
import {
  patientChangeOf,
  type PatientFields,
  type PatientRecord,
} from '@/shared/api/app/patients-contracts.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { useUIStore } from '@/shared/store/useUIStore/index.ts';
import { holdPreset } from '@/tests/utils/app-preset-codes.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { contactHit } from '@/tests/utils/appointment-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { fsi } from '@/tests/utils/bidi-marks.ts';
import { EMPTY_CONTACT_PROFILE } from '@/tests/utils/contact-doubles.ts';
import { patientRecord } from '@/tests/utils/patient-doubles.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

const viewport = vi.hoisted(() => ({ tier: 'desktop' as ViewportTier }));
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => viewport.tier,
  readViewportTier: () => viewport.tier,
}));

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: {
    dismiss: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    undo: vi.fn(),
  },
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));

const { enqueueMock } = vi.hoisted(() => ({ enqueueMock: vi.fn() }));
vi.mock('@/shared/hooks/useUploadQueue/index.ts', () => ({
  useUploadQueue: () => ({ enqueue: enqueueMock }),
}));

vi.mock('@/shared/api/app/patients-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPatient: vi.fn(),
  createPatient: vi.fn(),
  restorePatient: vi.fn(),
  updatePatient: vi.fn(),
}));
vi.mock('@/shared/api/app/contacts-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchContact: vi.fn(),
  findContactsByPhone: vi.fn(),
}));
vi.mock('@/shared/api/app/leads-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchLead: vi.fn(),
}));
vi.mock('@/shared/api/app/patient-images-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  attachPatientImage: vi.fn(),
}));

import { PatientDrawer } from './PatientDrawer.tsx';

/** 10:00 on 3 Oct, clinic time. */
const NOW = new Date('2026-10-03T04:30:00Z');

/** Dharti Galani, #3508 — a patient on +91 82006 03212. */
const DHARTI = patientRecord({
  id: 'pat_dharti000000000000000',
  seq: 3508,
  contactId: 'con_dharti000000000000000',
  firstName: 'Dharti',
  lastName: 'Galani',
  name: 'Dharti Galani',
  phone: '+918200603212',
  phones: [{ phone: '+918200603212', isPrimary: true, isOnWhatsapp: true }],
  status: 'regular',
  consents: ['data', 'photos'],
});
const DHARTI_DIGITS = '8200603212';

/** Dharti as the duplicate check finds her: a person with a file. */
const DHARTI_PERSON: ContactSummary & ContactProfile = {
  ...contactHit({
    id: DHARTI.contactId,
    contactNumber: 1100,
    firstName: 'Dharti',
    lastName: 'Galani',
    name: 'Dharti Galani',
    primaryPhone: DHARTI.phone,
    patientId: DHARTI.id,
    openLeadId: null,
  }),
  ...EMPTY_CONTACT_PROFILE,
  patientNumber: 3508,
};

/** Riya Mehta — someone the clinic knows (a lead's person) without a patient file. */
const RIYA_PERSON: ContactSummary & ContactProfile = {
  ...contactHit(),
  ...EMPTY_CONTACT_PROFILE,
};
const RIYA_DIGITS = '9825011241';

/** The lead a New patient link can come from, and its person. */
const LEAD_ID = 'lead_anaya0000000000000000';
const LEAD_CONTACT_ID = 'con_anaya0000000000000000';
const ANAYA: Contact = {
  ...contactHit({
    id: LEAD_CONTACT_ID,
    firstName: 'Anaya',
    lastName: 'Desai',
    name: 'Anaya Desai',
    primaryPhone: '+919876500005',
  }),
  ...EMPTY_CONTACT_PROFILE,
  phones: [{ phone: '+919876500005', isPrimary: true, isOnWhatsapp: true }],
};

/** The id and number clinozy-be gives the next patient. */
const NEW_PATIENT_ID = 'pat_new00000000000000000';
const NEW_CONTACT_ID = 'con_new00000000000000000';

/** The patients clinozy-be holds, by id — a create or a save writes here, a read answers from it. */
let saved = new Map<string, PatientRecord>();

/** A record with the drawer's fields written over it, as the server would answer the save. */
function recordWith(base: PatientRecord, fields: PatientFields): PatientRecord {
  const phones = [fields.phone, fields.phone2].filter((phone): phone is string =>
    Boolean(phone),
  );
  return {
    ...base,
    firstName: fields.firstName,
    lastName: fields.lastName,
    name: [fields.firstName, fields.lastName].filter(Boolean).join(' '),
    phone: fields.phone,
    phone2: fields.phone2,
    phones: phones.map((phone, index) => ({
      phone,
      isPrimary: index === 0,
      isOnWhatsapp: true,
    })),
    gender: fields.gender,
    dateOfBirth: fields.dateOfBirth,
    address: fields.address,
    referralSource: fields.referralSource,
    referredByName: fields.referredByName,
    homeBranchId: fields.homeBranchId,
    types: fields.types,
    status: fields.status,
    conversion: fields.conversion ?? 'not_converted',
    followUpAt: fields.followUpAt,
    notes: fields.notes,
    consents: fields.consents,
    hasMarketingConsent: fields.consents.includes('marketing'),
    updatedAt: new Date().toISOString(),
  };
}

function setUser() {
  return userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
}

/** The member holding the `role` preset's codes. */
function asRole(role: Role) {
  holdPreset(role);
}

function renderCreate(prefill?: { name?: string; phone?: string; leadId?: string }) {
  const onCreated = vi.fn();
  const onClose = vi.fn();
  const view = renderWithProviders(
    <PatientDrawer
      mode="create"
      open
      prefill={prefill}
      onClose={onClose}
      onCreated={onCreated}
    />,
  );
  return { ...view, onCreated, onClose };
}

async function drawer(testId = 'patient-drawer') {
  return screen.findByTestId(testId);
}

/** Fill the two required fields. */
async function fillRequired(
  user: ReturnType<typeof setUser>,
  { first = 'Priya', mobile = '9876500001' } = {},
) {
  await user.type(await screen.findByTestId('patient-drawer-first-name'), first);
  await user.type(screen.getByTestId('patient-drawer-mobile'), mobile);
}

/** Let the last duplicate-number lookup answer, and the drawer render its answer. */
async function lookupAnswered() {
  await act(async () => {
    await vi.mocked(findContactsByPhone).mock.results.at(-1)?.value;
  });
}

/** The vars of the last create. */
function lastCreate() {
  const call = vi.mocked(createPatient).mock.lastCall?.[0];
  if (!call) throw new Error('nothing was created');
  return call;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  viewport.tier = 'desktop';
  saved = new Map([[DHARTI.id, structuredClone(DHARTI)]]);
  enqueueMock.mockReset();
  enqueueMock.mockImplementation((files: readonly File[]) => ({
    accepted: files.length,
    skipped: 0,
  }));
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  vi.mocked(fetchPatient).mockReset();
  vi.mocked(fetchPatient).mockImplementation(async (patientId) => {
    const record = saved.get(patientId);
    if (!record) {
      throw new HttpError('Not found', 404, `/app/patients/${patientId}`, 'GET');
    }
    return structuredClone(record);
  });
  vi.mocked(createPatient).mockReset();
  vi.mocked(createPatient).mockImplementation(async ({ fields, person }) => {
    const created = recordWith(
      patientRecord({
        id: NEW_PATIENT_ID,
        seq: 3509,
        contactId:
          person !== 'new' && 'contactId' in person ? person.contactId : NEW_CONTACT_ID,
        consents: [],
      }),
      fields,
    );
    saved.set(created.id, created);
    return structuredClone(created);
  });
  vi.mocked(restorePatient).mockReset();
  vi.mocked(updatePatient).mockReset();
  vi.mocked(updatePatient).mockImplementation(async ({ record, fields }) => {
    const next = recordWith(record, fields);
    saved.set(next.id, next);
    return structuredClone(next);
  });
  vi.mocked(findContactsByPhone).mockReset();
  vi.mocked(findContactsByPhone).mockImplementation(async (phone) =>
    [DHARTI_PERSON, RIYA_PERSON].filter((person) => person.primaryPhone === phone),
  );
  vi.mocked(fetchContact).mockReset();
  vi.mocked(fetchContact).mockResolvedValue(ANAYA);
  vi.mocked(fetchLead).mockReset();
  vi.mocked(fetchLead).mockImplementation(
    async (leadId) => ({ id: leadId, contactId: LEAD_CONTACT_ID }) as LeadRecord,
  );
  vi.mocked(attachPatientImage).mockReset();
  signInTestMember();
});
afterEach(() => {
  vi.useRealTimers();
  useUIStore.setState({ previewRole: null });
  useOrganizationStore.getState().clearOrganization();
});

describe('PatientDrawer — New patient (KICKOFF §6.5)', () => {
  it('opens on step 1 with the design’s header, Quick fill and footer', async () => {
    renderCreate();
    const panel = await drawer();
    expect(within(panel).getByTestId('patient-drawer-title')).toHaveTextContent(
      'New patient',
    );
    expect(within(panel).getByText('Creates or updates the contact too')).toBeVisible();
    const quickFill = within(panel).getByTestId('patient-drawer-quick-fill');
    expect(
      within(quickFill)
        .getAllByRole('button')
        .map((chip) => chip.textContent),
    ).toEqual(['Walk-in today', 'Referred by patient', 'From Instagram', 'LHR patient']);
    expect(within(panel).getByTestId('patient-drawer-step-contact')).toHaveAttribute(
      'data-status',
      'open',
    );
    expect(within(panel).getByRole('group', { name: 'Contact' })).toBeInTheDocument();
    expect(within(panel).getByLabelText(/^First name/)).toBeRequired();
    expect(within(panel).getByText('primary · WhatsApp')).toBeInTheDocument();
    // The badges — Aesthetic picked from the start (H:4685), the status — and the summary.
    expect(within(panel).getByTestId('patient-drawer-badges')).toHaveTextContent(
      'AestheticNew',
    );
    // Each summary part isolated: a name or a mobile stays whole on a right-to-left page.
    expect(within(panel).getByTestId('patient-drawer-footer')).toHaveTextContent(
      `${fsi('New patient')} · ${fsi('Aesthetic')}`,
    );
    expect(within(panel).getByTestId('patient-drawer-save')).toHaveTextContent(
      'Create patient',
    );
    expect(within(panel).getByText('Create & add another')).toBeInTheDocument();
    expect(await axeForDialog(panel)).toHaveNoViolations();
  });

  it('prefills First / Last name and Mobile from the URL', async () => {
    renderCreate({ name: 'Priya Shah Mehta', phone: '+919876543210' });
    await drawer();
    expect(screen.getByTestId('patient-drawer-first-name')).toHaveValue('Priya');
    expect(screen.getByTestId('patient-drawer-last-name')).toHaveValue('Shah Mehta');
    expect(screen.getByTestId('patient-drawer-mobile')).toHaveValue('98765 43210');
  });

  it('opens the step with an empty required field and says "Add name and mobile"', async () => {
    const user = setUser();
    const { onCreated } = renderCreate();
    const panel = await drawer();
    await user.click(within(panel).getByTestId('patient-drawer-step-contact-next'));
    expect(within(panel).getByTestId('patient-drawer-step-clinic')).toHaveAttribute(
      'data-status',
      'open',
    );
    await user.click(within(panel).getByTestId('patient-drawer-save'));
    expect(notifyMock.warning).toHaveBeenCalledWith('Add name and mobile');
    expect(within(panel).getByTestId('patient-drawer-step-contact')).toHaveAttribute(
      'data-status',
      'open',
    );
    expect(createPatient).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('stops a mobile that is not ten digits with "Enter a 10-digit mobile"', async () => {
    const user = setUser();
    const { onCreated } = renderCreate();
    await fillRequired(user, { mobile: '98765' });
    await user.click(screen.getByTestId('patient-drawer-save'));
    expect(notifyMock.warning).toHaveBeenCalledWith('Enter a 10-digit mobile');
    const mobile = screen.getByTestId('patient-drawer-mobile');
    expect(mobile).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a 10-digit mobile');
    expect(createPatient).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
  });

  // QA-03: "123" in Mobile read "Complete" on step 1 while Save refused it.
  it('keeps "Contact & personal" flagged while the mobile is not ten digits from 6–9', async () => {
    const user = setUser();
    renderCreate();
    const panel = await drawer();
    const contact = () => within(panel).getByTestId('patient-drawer-step-contact');
    const head = () => within(panel).getByTestId('patient-drawer-step-contact-trigger');
    await fillRequired(user, { first: 'QA unsaved check', mobile: '123' });
    await user.click(within(panel).getByTestId('patient-drawer-step-contact-next'));

    expect(contact()).toHaveAttribute('data-status', 'missing');
    expect(head()).toHaveTextContent('Enter a 10-digit mobile');
    expect(head()).not.toHaveTextContent('Complete');

    // Ten digits that start 6–9: the step reads done.
    await user.click(head());
    await user.clear(within(panel).getByTestId('patient-drawer-mobile'));
    await user.type(within(panel).getByTestId('patient-drawer-mobile'), '9876500001');
    await user.click(within(panel).getByTestId('patient-drawer-step-contact-next'));
    expect(contact()).toHaveAttribute('data-status', 'done');
    expect(createPatient).not.toHaveBeenCalled();
  });

  it('creates the patient with a new person and toasts "Patient #3509 created" with "Open file"', async () => {
    const user = setUser();
    const { onCreated } = renderCreate();
    await fillRequired(user);
    await user.type(screen.getByTestId('patient-drawer-last-name'), 'Shah');
    await user.click(screen.getByTestId('patient-drawer-step-contact-next'));
    // New patients start as Aesthetic (H:4685); LHR joins it.
    await user.click(screen.getByTestId('patient-drawer-types-lhr'));
    expect(screen.getByTestId('patient-drawer-footer')).toHaveTextContent(
      `${fsi('Priya Shah')} · ${fsi('Aesthetic, LHR')} · ${fsi('+91 98765 00001')}`,
    );
    await user.click(screen.getByTestId('patient-drawer-save'));

    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(createPatient).toHaveBeenCalledTimes(1);
    expect(lastCreate()).toEqual({
      fields: {
        firstName: 'Priya',
        lastName: 'Shah',
        phone: '+919876500001',
        phone2: null,
        address: null,
        homeBranchId: expect.stringMatching(/.+/),
        gender: null,
        dateOfBirth: null,
        age: null,
        allergies: { state: 'notAsked' },
        types: ['aesthetic', 'lhr'],
        status: 'new',
        conversion: null,
        referredByName: null,
        referralSource: null,
        followUpAt: null,
        notes: null,
        consents: [],
      },
      person: 'new',
      sent: [],
      idempotencyKey: expect.any(String),
    });
    expect(onCreated.mock.calls[0]?.[0]).toMatchObject({
      id: NEW_PATIENT_ID,
      seq: 3509,
      name: 'Priya Shah',
    });
    expect(notifyMock.success).toHaveBeenCalledWith(
      expect.stringMatching(/^Patient #3509 created/),
      { action: { label: 'Open file', onClick: expect.any(Function) } },
    );
    expect(enqueueMock).not.toHaveBeenCalled();
  });

  it('fills fields from Quick fill without saving', async () => {
    const user = setUser();
    renderCreate();
    const panel = await drawer();
    await user.click(within(panel).getByTestId('patient-drawer-quick-fill-walkIn'));
    await user.click(within(panel).getByTestId('patient-drawer-step-contact-next'));
    expect(screen.getByTestId('patient-drawer-referrer-type-walk_in')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('patient-drawer-status-new')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(within(panel).getByTestId('patient-drawer-quick-fill-lhr'));
    expect(screen.getByTestId('patient-drawer-types-lhr')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // "LHR patient" sets LHR only.
    expect(screen.getByTestId('patient-drawer-types-aesthetic')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(notifyMock.success).not.toHaveBeenCalled();
    expect(createPatient).not.toHaveBeenCalled();
  });

  it('sets the follow-up from a quick chip computed from today', async () => {
    const user = setUser();
    renderCreate();
    await drawer();
    await user.click(screen.getByTestId('patient-drawer-step-contact-next'));
    const tomorrow = screen.getByTestId('patient-drawer-follow-up-tomorrow');
    expect(tomorrow).toHaveTextContent('Tomorrow 10:30');
    await user.click(tomorrow);
    expect(tomorrow).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('patient-drawer-follow-up-time')).toHaveTextContent(
      '10:30',
    );
  });

  it('warns about a mobile another patient already has, when the field loses focus', async () => {
    const user = setUser();
    renderCreate();
    await fillRequired(user, { mobile: DHARTI_DIGITS });
    await user.tab();
    const notice = await screen.findByTestId('patient-drawer-duplicate');
    expect(findContactsByPhone).toHaveBeenCalledWith(DHARTI.phone);
    expect(notice).toHaveTextContent('Same mobile as Dharti Galani · #3508');
    // "Open file" once the patient on it is read.
    expect(
      await screen.findByTestId('patient-drawer-duplicate-action'),
    ).toHaveTextContent('Open file');
    expect(fetchPatient).toHaveBeenCalledWith(DHARTI.id);
    // Editing the mobile drops the notice until it is checked again.
    await user.type(screen.getByTestId('patient-drawer-mobile'), '{Backspace}');
    expect(screen.queryByTestId('patient-drawer-duplicate')).not.toBeInTheDocument();
  });

  it('opens the file on someone the clinic already knows, with a notice and no action', async () => {
    const user = setUser();
    const { onCreated } = renderCreate();
    await fillRequired(user, { first: 'Riya', mobile: RIYA_DIGITS });
    await user.tab();
    const notice = await screen.findByTestId('patient-drawer-duplicate');
    expect(notice).not.toHaveTextContent('Same mobile as');
    expect(screen.queryByTestId('patient-drawer-duplicate-action')).toBeNull();

    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    // The new file is the known person's, not a new contact.
    expect(lastCreate().person).toEqual({
      contactId: RIYA_PERSON.id,
      known: { seen: RIYA_PERSON, answers: {} },
    });
    expect(onCreated.mock.calls[0]?.[0]).toMatchObject({ contactId: RIYA_PERSON.id });
  });

  describe('someone whose file was deleted (bug 20)', () => {
    /** Riya's deleted file, #2, and Riya as the number finds her. */
    const REMOVED = patientRecord({
      id: 'pat_riya00000000000000000',
      seq: 2,
      contactId: RIYA_PERSON.id,
      name: 'Riya Mehta',
    });
    const typeRiya = async () => {
      const user = setUser();
      const view = renderCreate();
      await fillRequired(user, { first: 'Riya', mobile: RIYA_DIGITS });
      await user.tab();
      return {
        user,
        ...view,
        notice: await screen.findByTestId('patient-drawer-duplicate'),
      };
    };
    beforeEach(() => {
      asRole('owner');
      vi.mocked(findContactsByPhone).mockResolvedValue([
        { ...RIYA_PERSON, removedPatientId: REMOVED.id, removedPatientNumber: 2 },
      ]);
      vi.mocked(restorePatient).mockResolvedValue(REMOVED);
    });

    it('offers it back, and opens it once it is', async () => {
      const { user, router, notice, onCreated } = await typeRiya();
      expect(notice).toHaveTextContent(
        `${fsi(RIYA_PERSON.name)} had patient file ${fsi('#2')}, which was deleted`,
      );
      const reopen = within(notice).getByRole('button', { name: 'Reopen file' });
      await user.dblClick(reopen);
      await waitFor(() =>
        expect(notifyMock.success).toHaveBeenCalledWith(`Patient ${fsi('#2')} reopened`),
      );
      expect(restorePatient).toHaveBeenCalledOnce();
      expect(restorePatient).toHaveBeenCalledWith(REMOVED.id, expect.any(String));
      expect(notifyMock.success).toHaveBeenCalledOnce();
      // What was typed for the new file is not dropped unasked, as with "Open file".
      await user.click(await screen.findByRole('button', { name: 'Discard' }));
      await waitFor(() =>
        expect(router.state.location.pathname).toContain(`/patients/${REMOVED.id}`),
      );
      expect(createPatient).not.toHaveBeenCalled();
      expect(onCreated).not.toHaveBeenCalled();
    });

    it('holds the drawer’s exits and its save while the file comes back, and never opens it once the drawer is gone', async () => {
      const { promise, resolve } = Promise.withResolvers<PatientRecord>();
      vi.mocked(restorePatient).mockReturnValue(promise);
      const { user, router, notice, onClose, unmount } = await typeRiya();
      await user.click(within(notice).getByRole('button', { name: 'Reopen file' }));
      await waitFor(() => expect(restorePatient).toHaveBeenCalled());
      await user.click(screen.getByTestId('patient-drawer-save'));
      await user.keyboard('{Escape}');
      expect(createPatient).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();

      unmount();
      await act(async () => resolve(REMOVED));
      expect(notifyMock.success).not.toHaveBeenCalled();
      expect(router.state.location.pathname).toBe('/');
    });

    it('brings back the file of the person picked, when two on the number had one', async () => {
      const son = {
        ...RIYA_PERSON,
        id: 'con_aarav0000000000000000',
        firstName: 'Aarav',
        name: 'Aarav Mehta',
        removedPatientId: 'pat_aarav0000000000000000',
        removedPatientNumber: 7,
      };
      vi.mocked(findContactsByPhone).mockResolvedValue([
        { ...RIYA_PERSON, removedPatientId: REMOVED.id, removedPatientNumber: 2 },
        son,
      ]);
      const user = setUser();
      renderCreate();
      await fillRequired(user, { first: 'Kavya', mobile: RIYA_DIGITS });
      await user.tab();
      await user.click(
        await screen.findByRole('button', { name: new RegExp(RIYA_PERSON.name) }),
      );
      const notice = () => screen.findByTestId('patient-drawer-duplicate');
      expect(await notice()).toHaveTextContent('#2');
      await user.click(screen.getByRole('button', { name: /^Aarav Mehta/ }));
      await waitFor(async () => expect(await notice()).toHaveTextContent('#7'));
      await user.click(screen.getByRole('button', { name: 'Reopen file' }));
      await waitFor(() =>
        expect(restorePatient).toHaveBeenCalledWith(
          son.removedPatientId,
          expect.any(String),
        ),
      );
      expect(restorePatient).toHaveBeenCalledOnce();
    });

    it('says neither until the member’s codes have answered', async () => {
      useOrganizationStore.setState({ permissionsResolved: false } as never);
      const { notice } = await typeRiya();
      expect(notice).toHaveTextContent('which was deleted');
      expect(notice).not.toHaveTextContent('an Owner or Admin');
      expect(within(notice).queryByRole('button')).toBeNull();
    });

    it('still makes a new file when that is what is saved', async () => {
      const { user, onCreated } = await typeRiya();
      await user.click(screen.getByTestId('patient-drawer-save'));
      await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
      expect(lastCreate().person).toMatchObject({ contactId: RIYA_PERSON.id });
      expect(restorePatient).not.toHaveBeenCalled();
    });

    it('keeps the form and reads the person again when the reopen is refused', async () => {
      vi.mocked(restorePatient).mockRejectedValue(
        new HttpError('Already a patient', 409, '/restore', 'POST'),
      );
      const { user, notice } = await typeRiya();
      const lookups = vi.mocked(findContactsByPhone).mock.calls.length;
      await user.click(within(notice).getByRole('button', { name: 'Reopen file' }));
      await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
      await waitFor(() =>
        expect(vi.mocked(findContactsByPhone).mock.calls.length).toBeGreaterThan(lookups),
      );
      expect(screen.getByTestId('patient-drawer-first-name')).toHaveValue('Riya');
      expect(notifyMock.success).not.toHaveBeenCalled();
    });

    it('says who can reopen it to a member who may not delete patients', async () => {
      asRole('front_desk');
      const { notice } = await typeRiya();
      await waitFor(() =>
        expect(notice).toHaveTextContent('an Owner or Admin can reopen it'),
      );
      expect(within(notice).queryByRole('button')).toBeNull();
    });
  });

  it('opens the file on the lead’s person when New patient comes from a lead', async () => {
    const user = setUser();
    const { onCreated } = renderCreate({ name: 'Anaya Desai', leadId: LEAD_ID });
    await waitFor(() => expect(fetchLead).toHaveBeenCalledWith(LEAD_ID));
    await user.type(await screen.findByTestId('patient-drawer-mobile'), '9876500005');
    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(lastCreate().person).toEqual({
      contactId: LEAD_CONTACT_ID,
      known: { seen: ANAYA, answers: {} },
    });
  });

  it('asks which value to keep for a typed detail that differs, and waits for the answer', async () => {
    vi.mocked(findContactsByPhone).mockResolvedValue([
      { ...RIYA_PERSON, address: '5 Old Road', gender: null },
    ]);
    const user = setUser();
    const { onCreated } = renderCreate();
    await fillRequired(user, { first: 'Riya', mobile: RIYA_DIGITS });
    await user.type(screen.getByTestId('patient-drawer-address'), '12 Law Garden');
    await user.click(screen.getByTestId('patient-drawer-gender-female'));
    const typed = await screen.findByTestId('patient-drawer-keep-address-typed');
    expect(typed).toHaveTextContent('Typed: 12 Law Garden');
    expect(screen.getByTestId('patient-drawer-keep-address-saved')).toHaveTextContent(
      'Saved: 5 Old Road',
    );
    // An empty saved detail is filled without a question.
    expect(screen.queryByTestId('patient-drawer-keep-gender')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('patient-drawer-save'));
    expect(notifyMock.warning).toHaveBeenCalledWith(
      'Answer the question under Mobile first',
    );
    expect(createPatient).not.toHaveBeenCalled();

    await user.click(typed);
    expect(await axeForDialog(await drawer())).toHaveNoViolations();
    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(lastCreate().person).toMatchObject({
      contactId: RIYA_PERSON.id,
      known: { answers: { address: 'typed' } },
    });
  });

  it('asks who the file is for when another name is typed on a known number', async () => {
    const user = setUser();
    const { onCreated } = renderCreate();
    await fillRequired(user, { first: 'Aarav', mobile: RIYA_DIGITS });
    await user.tab();
    const other = await screen.findByTestId('patient-drawer-who-someone-else');
    expect(screen.getByTestId('patient-drawer-person')).toHaveTextContent(
      'Who is this file for?',
    );
    await user.click(screen.getByTestId('patient-drawer-save'));
    expect(createPatient).not.toHaveBeenCalled();

    await user.click(other);
    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    // A new person in the household the number belongs to, never a file in her name.
    expect(lastCreate().person).toEqual({ householdOf: RIYA_PERSON.id });
  });

  it('opens the file on the person picked among those on one number', async () => {
    const son = { ...RIYA_PERSON, id: 'con_aarav0000000000000000', name: 'Aarav Mehta' };
    vi.mocked(findContactsByPhone).mockResolvedValue([DHARTI_PERSON, son, RIYA_PERSON]);
    const user = setUser();
    const { onCreated } = renderCreate();
    await fillRequired(user, { first: 'Rhea', mobile: RIYA_DIGITS });
    await user.tab();
    await user.click(await screen.findByTestId(`patient-drawer-who-${son.id}`));
    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(lastCreate().person).toMatchObject({ contactId: son.id });
  });

  it('waits for the lead’s person rather than drop what was typed about them', async () => {
    vi.mocked(fetchContact).mockRejectedValueOnce(new HttpError('Bad', 400, '/x', 'GET'));
    const user = setUser();
    const { onCreated } = renderCreate({ name: 'Anaya Desai', leadId: LEAD_ID });
    await user.type(await screen.findByTestId('patient-drawer-mobile'), '9876500005');
    await user.type(screen.getByTestId('patient-drawer-address'), '12 Law Garden');
    await waitFor(() => expect(fetchContact).toHaveBeenCalled());
    await user.click(screen.getByTestId('patient-drawer-save'));
    expect(createPatient).not.toHaveBeenCalled();
    // The save asked for them again; the next one has them.
    await waitFor(async () => {
      await user.click(screen.getByTestId('patient-drawer-save'));
      expect(onCreated).toHaveBeenCalled();
    });
    expect(lastCreate().person).toMatchObject({ known: { seen: ANAYA } });
  });

  it('never makes a second person of a lead who has a file already', async () => {
    vi.mocked(fetchContact).mockResolvedValue({ ...ANAYA, patientId: DHARTI.id });
    const user = setUser();
    const { onCreated } = renderCreate({ name: 'Anaya Desai', leadId: LEAD_ID });
    await user.type(await screen.findByTestId('patient-drawer-mobile'), '9876500099');
    await screen.findByTestId('patient-drawer-duplicate');
    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(lastCreate().person).toEqual({ contactId: LEAD_CONTACT_ID });
  });

  it('asks when two people on the number have the typed name', async () => {
    vi.mocked(findContactsByPhone).mockResolvedValue([
      RIYA_PERSON,
      { ...RIYA_PERSON, id: 'con_rtwo00000000000000000' },
    ]);
    const user = setUser();
    renderCreate();
    await fillRequired(user, { first: 'Riya Mehta', mobile: RIYA_DIGITS });
    await user.tab();
    expect(await screen.findByTestId('patient-drawer-who')).toBeInTheDocument();
  });

  it('leaves the saved details alone for a member who may not change a contact', async () => {
    useOrganizationStore
      .getState()
      .setPermissions(['organization:read', 'patient:read', 'patient:create']);
    vi.mocked(findContactsByPhone).mockResolvedValue([
      { ...RIYA_PERSON, address: '5 Old Road' },
    ]);
    const user = setUser();
    const { onCreated } = renderCreate();
    await fillRequired(user, { first: 'Riya', mobile: RIYA_DIGITS });
    await user.type(screen.getByTestId('patient-drawer-address'), '12 Law Garden');
    expect(await screen.findByTestId('patient-drawer-person')).toHaveTextContent(
      'Your role can’t change their saved details',
    );
    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(lastCreate().person).toEqual({ contactId: RIYA_PERSON.id });
  });

  it('"Create & add another" saves, then restarts the drawer empty', async () => {
    const user = setUser();
    const { onCreated } = renderCreate({ name: 'Priya Shah' });
    await user.type(await screen.findByTestId('patient-drawer-mobile'), '9876500002');
    await user.click(screen.getByText('Create & add another'));
    await waitFor(() => expect(notifyMock.success).toHaveBeenCalledTimes(1));
    expect(createPatient).toHaveBeenCalledTimes(1);
    expect(onCreated).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByTestId('patient-drawer-first-name')).toHaveValue(''),
    );
    expect(screen.getByTestId('patient-drawer-mobile')).toHaveValue('');
  });

  it('keeps the draft when the connection drops, and saves again from "Retry"', async () => {
    const user = setUser();
    const { onCreated } = renderCreate();
    await fillRequired(user);
    vi.mocked(createPatient).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalledTimes(1));
    expect(notifyMock.error).toHaveBeenCalledWith(
      'Couldn’t save · connection dropped. Everything you entered is still here.',
      {
        id: 'patient-save-failed',
        action: { label: 'Retry', onClick: expect.any(Function) },
      },
    );
    expect(screen.getByTestId('patient-drawer-save')).toHaveTextContent('Retry save');
    expect(screen.getByText('Not saved · your changes are kept')).toBeInTheDocument();
    expect(screen.getByTestId('patient-drawer-first-name')).toHaveValue('Priya');

    const [, options] = notifyMock.error.mock.calls[0] as [
      string,
      { action: { onClick: () => void } },
    ];
    options.action.onClick();
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(createPatient).toHaveBeenCalledTimes(2);
  });

  it('outlines the field a validation error names and opens its step', async () => {
    const user = setUser();
    renderCreate();
    await fillRequired(user);
    vi.mocked(createPatient).mockRejectedValueOnce(
      new HttpError('Bad request', 400, '/app/patients', 'POST', {
        error: {
          type: 'validation_error',
          errors: [
            { field: 'body.follow_up_at', message: 'Pick a follow-up in the future' },
          ],
        },
      }),
    );
    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith('Pick a follow-up in the future'),
    );
    expect(screen.getByTestId('patient-drawer-step-clinic')).toHaveAttribute(
      'data-status',
      'open',
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a follow-up in the future');
    expect(screen.getByTestId('patient-drawer-save')).toHaveTextContent('Create patient');
  });

  it('reads the person’s fields under `contact` as the form’s own', async () => {
    const user = setUser();
    renderCreate();
    await fillRequired(user);
    await user.click(screen.getByTestId('patient-drawer-step-contact-next'));
    vi.mocked(createPatient).mockRejectedValueOnce(
      new HttpError('Bad request', 400, '/app/patients', 'POST', {
        error: {
          type: 'validation_error',
          errors: [{ field: 'body.contact.phones/0/phone', message: 'Not a mobile' }],
        },
      }),
    );
    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() => expect(notifyMock.error).toHaveBeenCalledWith('Not a mobile'));
    expect(screen.getByTestId('patient-drawer-step-contact')).toHaveAttribute(
      'data-status',
      'open',
    );
    expect(screen.getByTestId('patient-drawer-mobile')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });

  it('shows the duplicate notice when the server refuses the mobile as taken', async () => {
    const user = setUser();
    renderCreate();
    // Nobody is on the mobile when it is checked; someone is by the time it is saved.
    vi.mocked(findContactsByPhone).mockResolvedValueOnce([]);
    await fillRequired(user, { mobile: DHARTI_DIGITS });
    await user.click(screen.getByTestId('patient-drawer-step-contact-next'));
    vi.mocked(createPatient).mockRejectedValueOnce(
      new HttpError('Conflict', 409, '/app/patients', 'POST', {
        error: {
          reason: 'contact_phone_exists',
          detail: 'Another contact has this mobile',
        },
      }),
    );
    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith('Another contact has this mobile'),
    );
    expect(await screen.findByTestId('patient-drawer-duplicate')).toHaveTextContent(
      'Same mobile as Dharti Galani · #3508',
    );
    // The draft stays, on the step that holds the mobile.
    expect(screen.getByTestId('patient-drawer-step-contact')).toHaveAttribute(
      'data-status',
      'open',
    );
    expect(screen.getByTestId('patient-drawer-first-name')).toHaveValue('Priya');
    expect(screen.getByTestId('patient-drawer-save')).toHaveTextContent('Create patient');
  });

  it('takes photos dropped on the zone, and lets a pick be removed', async () => {
    const user = setUser();
    asRole('admin');
    renderCreate();
    await drawer();
    await user.click(screen.getByTestId('patient-drawer-step-contact-next'));
    const zone = screen.getByTestId('patient-drawer-photos');
    expect(zone).toHaveTextContent('Take or drop photos');
    expect(zone).toHaveTextContent('JPG or PNG · up to 10 MB each');
    const dropped = new File(['jpeg'], 'dropped.jpg', { type: 'image/jpeg' });
    fireEvent.dragOver(zone);
    fireEvent.drop(zone, { dataTransfer: { files: [dropped] } });
    expect(screen.getByText('dropped.jpg')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove dropped.jpg' }));
    expect(screen.queryByText('dropped.jpg')).not.toBeInTheDocument();
  });

  it('files the first photos on the new patient through the upload tray', async () => {
    const user = setUser();
    asRole('admin');
    const { onCreated } = renderCreate();
    await fillRequired(user);
    await user.click(screen.getByTestId('patient-drawer-step-contact-next'));
    const photo = new File(['jpeg'], 'before.jpg', { type: 'image/jpeg' });
    const note = new File(['pdf'], 'consent.pdf', { type: 'application/pdf' });
    await user.upload(screen.getByTestId('patient-drawer-photos-input'), [photo, note]);
    // Only images are taken; each pick is a removable chip.
    expect(screen.getByText('before.jpg')).toBeInTheDocument();
    expect(screen.queryByText('consent.pdf')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove before.jpg' })).toBeInTheDocument();

    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(enqueueMock).toHaveBeenCalledWith([photo], {
      onUploaded: expect.any(Function),
    });
    expect(attachPatientImage).not.toHaveBeenCalled();
    const [, target] = enqueueMock.mock.calls[0] as [
      File[],
      { onUploaded: (key: string, file: File) => Promise<void> },
    ];
    await target.onUploaded('org/patients/before.jpg', photo);
    expect(attachPatientImage).toHaveBeenCalledWith({
      patientId: NEW_PATIENT_ID,
      fileKey: 'org/patients/before.jpg',
      fileName: 'before.jpg',
    });
  });
});

describe('PatientDrawer — First photos need patient:update and the clinical record', () => {
  const CREATE = ['organization:read', 'patient:read', 'patient:create'] as const;
  it.each([
    ['both', ['patient:update', 'patient:clinical_record:read'], true],
    ['no clinical record (Front desk)', ['patient:update'], false],
    ['no patient:update', ['patient:clinical_record:read'], false],
  ] as const)('%s', async (_case, codes, offered) => {
    const user = setUser();
    useOrganizationStore.getState().setPermissions([...CREATE, ...codes]);
    renderCreate();
    await drawer();
    await user.click(screen.getByTestId('patient-drawer-step-contact-next'));
    expect(screen.getByTestId('patient-drawer-notes')).toBeInTheDocument();
    expect(screen.queryByTestId('patient-drawer-photos') !== null).toBe(offered);
  });
});

describe('PatientDrawer — Edit patient', () => {
  function renderEdit(
    onSaved = vi.fn(),
    patient: PatientRecord = DHARTI,
    onClose = vi.fn(),
  ) {
    renderWithProviders(
      <PatientDrawer
        mode="edit"
        open
        patient={patient}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );
    return onSaved;
  }

  it('opens prefilled with the "#ID" tag, and saves with "<name> saved"', async () => {
    const user = setUser();
    asRole('admin');
    const onSaved = renderEdit();
    const panel = await drawer();
    expect(within(panel).getByTestId('patient-drawer-title')).toHaveTextContent(
      'Edit patient',
    );
    expect(within(panel).getByTestId('patient-drawer-tag')).toHaveTextContent('#3508');
    expect(
      within(panel).queryByTestId('patient-drawer-quick-fill'),
    ).not.toBeInTheDocument();
    expect(within(panel).getByTestId('patient-drawer-first-name')).toHaveValue('Dharti');
    expect(within(panel).getByTestId('patient-drawer-mobile')).toHaveValue('82006 03212');
    // The closed step peeks at its values.
    expect(
      within(panel).getByTestId('patient-drawer-step-clinic-peek'),
    ).toBeInTheDocument();

    await user.clear(within(panel).getByTestId('patient-drawer-last-name'));
    await user.type(within(panel).getByTestId('patient-drawer-last-name'), 'Patel');
    await user.click(within(panel).getByTestId('patient-drawer-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(updatePatient).toHaveBeenCalledWith({
      record: DHARTI,
      fields: expect.objectContaining({
        firstName: 'Dharti',
        lastName: 'Patel',
        phone: DHARTI.phone,
        status: 'regular',
        consents: ['data', 'photos'],
      }),
      sent: [],
      idempotencyKey: expect.any(String),
    });
    expect(notifyMock.success).toHaveBeenCalledWith('Dharti Patel saved');
    expect(onSaved.mock.calls[0]?.[0]).toMatchObject({ lastName: 'Patel' });
  });

  it('never warns about the edited patient’s own mobile, but does about another’s', async () => {
    const user = setUser();
    asRole('admin');
    const raam = patientRecord({
      id: 'pat_raam00000000000000000',
      seq: 3441,
      firstName: 'Raam',
      lastName: 'Shah',
      name: 'Raam Shah',
      phone: '+919879521034',
    });
    renderEdit(vi.fn(), raam);
    const mobile = await screen.findByTestId('patient-drawer-mobile');
    await user.click(mobile);
    await user.tab();
    await waitFor(() => expect(findContactsByPhone).toHaveBeenCalledWith(raam.phone));
    await lookupAnswered();
    expect(screen.queryByTestId('patient-drawer-duplicate')).not.toBeInTheDocument();

    await user.clear(mobile);
    await user.type(mobile, DHARTI_DIGITS);
    await user.tab();
    expect(await screen.findByTestId('patient-drawer-duplicate')).toHaveTextContent(
      'Same mobile as Dharti Galani · #3508',
    );

    // Someone the clinic knows without a file says nothing on an edit — only a create opens on them.
    await user.clear(mobile);
    await user.type(mobile, RIYA_DIGITS);
    await user.tab();
    await waitFor(() =>
      expect(findContactsByPhone).toHaveBeenCalledWith(RIYA_PERSON.primaryPhone),
    );
    await lookupAnswered();
    expect(screen.queryByTestId('patient-drawer-duplicate')).not.toBeInTheDocument();
  });

  it('reads the patient again on a stale save and restarts the form on what was saved', async () => {
    const user = setUser();
    asRole('admin');
    const onSaved = renderEdit();
    const panel = await drawer();
    await user.clear(within(panel).getByTestId('patient-drawer-last-name'));
    await user.type(within(panel).getByTestId('patient-drawer-last-name'), 'Patel');
    // Someone saved Dharti meanwhile.
    const theirs = {
      ...DHARTI,
      lastName: 'Mehta',
      name: 'Dharti Mehta',
      updatedAt: NOW.toISOString(),
    };
    saved.set(DHARTI.id, theirs);
    vi.mocked(updatePatient).mockRejectedValueOnce(
      new HttpError('Conflict', 409, `/app/patients/${DHARTI.id}`, 'PATCH', {
        error: { reason: 'record_changed', detail: 'Someone saved this meanwhile' },
      }),
    );
    await user.click(within(panel).getByTestId('patient-drawer-save'));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith(
        'Someone else saved this meanwhile. Reload to see their changes, then make yours again.',
        {
          id: 'patient-save-failed',
          action: { label: 'Reload', onClick: expect.any(Function) },
        },
      ),
    );
    expect(onSaved).not.toHaveBeenCalled();

    const [, options] = notifyMock.error.mock.calls[0] as [
      string,
      { action: { onClick: () => void } },
    ];
    options.action.onClick();
    await waitFor(() =>
      expect(within(panel).getByTestId('patient-drawer-last-name')).toHaveValue('Mehta'),
    );
    expect(fetchPatient).toHaveBeenCalledWith(DHARTI.id);

    // The next save carries what was read again.
    await user.click(within(panel).getByTestId('patient-drawer-save'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(vi.mocked(updatePatient).mock.lastCall?.[0].record).toMatchObject({
      lastName: 'Mehta',
      updatedAt: NOW.toISOString(),
    });
  });

  describe('the Birth date · Age chips (bug 63)', () => {
    const chip = (mode: 'date' | 'age') =>
      screen.getByTestId(`patient-drawer-birth-mode-${mode}`);
    /** The person's change the last save sends. */
    const lastPersonChange = () => {
      const call = vi.mocked(updatePatient).mock.lastCall?.[0];
      if (!call) throw new Error('nothing was saved');
      return patientChangeOf(call.record, call.fields).person;
    };

    it('fills the age from the birth date, and closes or saves without touching it', async () => {
      const user = setUser();
      asRole('admin');
      const onClose = vi.fn();
      const onSaved = renderEdit(vi.fn(), DHARTI, onClose);
      const panel = await drawer();
      await user.click(chip('age'));
      expect(within(panel).getByTestId('patient-drawer-age')).toHaveValue('30');
      expect(
        within(panel).getByText(
          'From the birth date · it stays unless you change the age',
        ),
      ).toBeVisible();
      expect(within(panel).queryByText(/approx\./)).not.toBeInTheDocument();
      // Nothing would be lost: no "Discard changes?"
      await user.click(within(panel).getByTestId('patient-drawer-close'));
      expect(onClose).toHaveBeenCalledTimes(1);

      await user.type(within(panel).getByTestId('patient-drawer-address'), ' West');
      await user.click(within(panel).getByTestId('patient-drawer-save'));
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      expect(lastPersonChange()).toMatchObject({ address: 'Adajan, Surat West' });
      expect(lastPersonChange()).not.toHaveProperty('date_of_birth');
      expect(lastPersonChange()).not.toHaveProperty('age');
    });

    it('saves another typed age as the age, and an emptied box as no birth', async () => {
      const user = setUser();
      asRole('admin');
      const onSaved = renderEdit();
      const panel = await drawer();
      await user.click(chip('age'));
      const age = within(panel).getByTestId('patient-drawer-age');
      await user.clear(age);
      await user.type(age, '25');
      expect(within(panel).getByText('approx. · counts up each year')).toBeVisible();
      await user.click(within(panel).getByTestId('patient-drawer-save'));
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      expect(lastPersonChange()).toMatchObject({ age: 25 });
    });

    it('keeps a typed age behind the Birth date chip and says so; emptying it clears', async () => {
      const user = setUser();
      asRole('admin');
      const onSaved = renderEdit(vi.fn(), {
        ...DHARTI,
        dateOfBirth: '1985-10-03',
        dateOfBirthIsApproximate: true,
        age: 41,
      });
      const panel = await drawer();
      await user.click(chip('date'));
      expect(within(panel).getByTestId('patient-drawer-birth-date')).toHaveTextContent(
        'Pick a date',
      );
      expect(within(panel).getByText('Age 41 stays until you pick a date')).toBeVisible();
      await user.click(chip('age'));
      const age = within(panel).getByTestId('patient-drawer-age');
      expect(age).toHaveValue('41');
      await user.clear(age);
      await user.click(within(panel).getByTestId('patient-drawer-save'));
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      expect(lastPersonChange()).toMatchObject({ date_of_birth: null });
    });

    it('makes a picked date the birth in place of a typed age', async () => {
      const user = setUser();
      asRole('admin');
      const onSaved = renderEdit(vi.fn(), {
        ...DHARTI,
        dateOfBirth: '1985-10-03',
        dateOfBirthIsApproximate: true,
        age: 41,
      });
      const panel = await drawer();
      await user.click(chip('date'));
      await user.click(within(panel).getByTestId('patient-drawer-birth-date'));
      const day = (await screen.findAllByRole('button')).find(
        (button) => button.hasAttribute('data-day') && button.textContent?.trim() === '2',
      );
      if (!day) throw new Error('no day 2');
      await user.click(day);
      await user.click(within(panel).getByTestId('patient-drawer-save'));
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      expect(lastPersonChange()).toMatchObject({ date_of_birth: '2026-10-02' });
      expect(lastPersonChange()).not.toHaveProperty('age');
    });

    it('opens the Age box on a bad age left behind the Birth date chip', async () => {
      const user = setUser();
      asRole('admin');
      renderCreate();
      await fillRequired(user);
      await user.click(chip('age'));
      await user.type(screen.getByTestId('patient-drawer-age'), '340');
      await user.click(chip('date'));
      await user.click(screen.getByTestId('patient-drawer-save'));
      expect(await screen.findByTestId('patient-drawer-age')).toHaveValue('340');
      expect(screen.getByText('Enter an age from 0 to 120')).toBeVisible();
      expect(createPatient).not.toHaveBeenCalled();
    });

    it('shows a colleague’s new birth in its own mode after a stale save’s Reload', async () => {
      const user = setUser();
      asRole('admin');
      renderEdit();
      const panel = await drawer();
      await user.click(chip('age'));
      const age = within(panel).getByTestId('patient-drawer-age');
      await user.clear(age);
      await user.type(age, '25');
      // A colleague replaced the birth date with an age meanwhile.
      saved.set(DHARTI.id, {
        ...DHARTI,
        dateOfBirth: '1985-10-03',
        dateOfBirthIsApproximate: true,
        age: 41,
        contactUpdatedAt: NOW.toISOString(),
      });
      vi.mocked(updatePatient).mockRejectedValueOnce(
        new HttpError('Conflict', 409, `/app/contacts/${DHARTI.contactId}`, 'PATCH', {
          error: { reason: 'record_changed', detail: 'Someone saved this meanwhile' },
        }),
      );
      await user.click(within(panel).getByTestId('patient-drawer-save'));
      await waitFor(() => expect(notifyMock.error).toHaveBeenCalledTimes(1));
      const [, options] = notifyMock.error.mock.calls[0] as [
        string,
        { action: { onClick: () => void } },
      ];
      options.action.onClick();
      await waitFor(() =>
        expect(within(panel).getByTestId('patient-drawer-age')).toHaveValue('41'),
      );
      await user.click(within(panel).getByTestId('patient-drawer-save'));
      await waitFor(() => expect(updatePatient).toHaveBeenCalledTimes(2));
      // Their birth stands, and the next save starts from it
      expect(lastPersonChange()).toBeNull();
      expect(vi.mocked(updatePatient).mock.lastCall?.[0].record.contactUpdatedAt).toBe(
        NOW.toISOString(),
      );
    });
  });

  describe('Allergies (bug 69)', () => {
    const openClinic = async (user: ReturnType<typeof setUser>) => {
      await user.click(await screen.findByTestId('patient-drawer-step-clinic-trigger'));
      return screen.findByTestId('patient-drawer-allergies-input');
    };
    const lastFileChange = () => {
      const call = vi.mocked(updatePatient).mock.lastCall?.[0];
      if (!call) throw new Error('nothing was saved');
      return patientChangeOf(call.record, call.fields).file;
    };

    it('saves an allergy typed but not added yet', async () => {
      const user = setUser();
      asRole('admin');
      const onSaved = renderEdit();
      const input = await openClinic(user);
      expect(screen.getByText('Not asked yet')).toBeVisible();
      await user.type(input, 'Latex{Enter}Iodine');
      await user.click(screen.getByTestId('patient-drawer-save'));
      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      expect(lastFileChange()).toMatchObject({ allergies: ['Latex', 'Iodine'] });
    });

    it('asks before typed text is discarded', async () => {
      const user = setUser();
      asRole('admin');
      const onClose = vi.fn();
      renderEdit(vi.fn(), DHARTI, onClose);
      await user.type(await openClinic(user), 'Lat');
      await user.click(screen.getByTestId('patient-drawer-close'));
      expect(await screen.findByTestId('confirm-dialog')).toHaveTextContent(
        'Discard changes?',
      );
      expect(onClose).not.toHaveBeenCalled();
    });

    it('stops a save on an allergy past the limit, on its step', async () => {
      const user = setUser();
      asRole('admin');
      renderEdit();
      const input = await openClinic(user);
      fireEvent.change(input, { target: { value: 'x'.repeat(121) } });
      await user.click(screen.getByTestId('patient-drawer-step-contact-trigger'));
      await user.click(screen.getByTestId('patient-drawer-save'));
      expect(await screen.findByTestId('patient-drawer-allergies-input')).toBeInvalid();
      expect(notifyMock.warning).toHaveBeenCalledWith(
        'Keep each allergy to 120 characters or fewer',
      );
      expect(updatePatient).not.toHaveBeenCalled();
    });

    it('shows a colleague’s allergies after a stale save’s Reload', async () => {
      const user = setUser();
      asRole('admin');
      renderEdit();
      await user.type(await openClinic(user), 'Latex{Enter}Io');
      saved.set(DHARTI.id, {
        ...DHARTI,
        allergies: ['Penicillin'],
        updatedAt: NOW.toISOString(),
      });
      vi.mocked(updatePatient).mockRejectedValueOnce(
        new HttpError('Conflict', 409, `/app/patients/${DHARTI.id}`, 'PATCH', {
          error: { reason: 'record_changed', detail: 'Someone saved this meanwhile' },
        }),
      );
      await user.click(screen.getByTestId('patient-drawer-save'));
      await waitFor(() => expect(notifyMock.error).toHaveBeenCalledTimes(1));
      const [, options] = notifyMock.error.mock.calls[0] as [
        string,
        { action: { onClick: () => void } },
      ];
      options.action.onClick();
      expect(
        await screen.findByRole('button', { name: `Remove ${fsi('Penicillin')}` }),
      ).toBeVisible();
      expect(screen.queryByRole('button', { name: `Remove ${fsi('Latex')}` })).toBeNull();
      expect(screen.getByTestId('patient-drawer-allergies-input')).toHaveValue('');
    });

    it('puts the server’s refusal of the mark on the field', async () => {
      const user = setUser();
      asRole('admin');
      renderEdit();
      await openClinic(user);
      await user.click(screen.getByTestId('patient-drawer-allergies-none-noneKnown'));
      vi.mocked(updatePatient).mockRejectedValueOnce(
        new HttpError('Bad request', 400, `/app/patients/${DHARTI.id}`, 'PATCH', {
          error: {
            type: 'validation_error',
            errors: [{ field: 'has_no_known_allergies', message: 'An allergy is saved' }],
          },
        }),
      );
      await user.click(screen.getByTestId('patient-drawer-save'));
      expect(await screen.findByText('An allergy is saved')).toBeVisible();
    });

    it('offers no "No known allergies" where the read did not carry it', async () => {
      const user = setUser();
      asRole('admin');
      renderEdit(vi.fn(), { ...DHARTI, hasNoKnownAllergies: null });
      await openClinic(user);
      expect(
        screen.queryByTestId('patient-drawer-allergies-none-noneKnown'),
      ).not.toBeInTheDocument();
    });

    it('is not there for a member who may not see them', async () => {
      const user = setUser();
      asRole('marketing');
      renderEdit(vi.fn(), { ...DHARTI, allergies: null, hasNoKnownAllergies: null });
      await user.click(await screen.findByTestId('patient-drawer-step-clinic-trigger'));
      expect(await screen.findByTestId('patient-drawer-types')).toBeVisible();
      expect(screen.queryByText('Allergies')).not.toBeInTheDocument();
    });

    it('is in New patient too, for a member who reads medical details', async () => {
      const user = setUser();
      asRole('admin');
      renderCreate();
      await fillRequired(user);
      await user.type(await openClinic(user), 'Latex');
      await user.click(screen.getByTestId('patient-drawer-save'));
      await waitFor(() => expect(createPatient).toHaveBeenCalledTimes(1));
      expect(lastCreate().fields.allergies).toEqual({
        state: 'listed',
        items: ['Latex'],
      });
    });

    it('is not in New patient for a member who may only register', async () => {
      const user = setUser();
      useOrganizationStore
        .getState()
        .setPermissions(['organization:read', 'patient:read', 'patient:create']);
      renderCreate();
      await user.click(await screen.findByTestId('patient-drawer-step-clinic-trigger'));
      expect(await screen.findByTestId('patient-drawer-types')).toBeVisible();
      expect(screen.queryByTestId('patient-drawer-allergies-input')).toBeNull();
    });
  });

  it('offers Delete with the delete ability, as "Delete this record?" with the summary', async () => {
    const user = setUser();
    asRole('admin');
    renderEdit();
    const panel = await drawer();
    await user.click(within(panel).getByTestId('patient-drawer-delete'));
    const confirm = await screen.findByTestId('confirm-dialog');
    expect(within(confirm).getByText('Delete this record?')).toBeInTheDocument();
    expect(within(confirm).getByTestId('confirm-record')).toHaveTextContent(
      'Dharti Galani',
    );
  });

  it('is view-only for a role without Edit — Marketing: Close, no Save, the controls disabled', async () => {
    asRole('marketing');
    renderEdit();
    const panel = await drawer();
    await waitFor(() =>
      expect(within(panel).queryByTestId('patient-drawer-save')).not.toBeInTheDocument(),
    );
    expect(
      within(panel).getByText('View only · your role can’t change this'),
    ).toBeVisible();
    expect(within(panel).getByTestId('patient-drawer-first-name')).toBeDisabled();
    expect(within(panel).queryByTestId('patient-drawer-delete')).not.toBeInTheDocument();
  });

  it('answers from the member’s own codes: patient:update edits, Delete needs patient:delete', async () => {
    useOrganizationStore
      .getState()
      .setPermissions(['organization:read', 'patient:read', 'patient:update']);
    renderEdit();
    const panel = await drawer();
    await waitFor(() =>
      expect(within(panel).getByTestId('patient-drawer-first-name')).toBeEnabled(),
    );
    expect(within(panel).getByTestId('patient-drawer-save')).toBeInTheDocument();
    expect(within(panel).queryByTestId('patient-drawer-delete')).not.toBeInTheDocument();
  });

  it('is view-only for a member holding patient:read alone', async () => {
    useOrganizationStore.getState().setPermissions(['organization:read', 'patient:read']);
    renderEdit();
    const panel = await drawer();
    await waitFor(() =>
      expect(within(panel).queryByTestId('patient-drawer-save')).not.toBeInTheDocument(),
    );
    expect(within(panel).getByTestId('patient-drawer-first-name')).toBeDisabled();
  });
});

describe('PatientDrawer — quick-add (Q-P2)', () => {
  function renderQuick(query = 'Priya Shah') {
    const onPick = vi.fn();
    renderWithProviders(
      <PatientDrawer mode="quick" open query={query} onClose={vi.fn()} onPick={onPick} />,
    );
    return onPick;
  }

  it('stacks the same form: its own sub line, "Back", no summary, the query as the name', async () => {
    renderQuick();
    const panel = await drawer('patient-quick-add');
    expect(
      within(panel).getByText('What the clinic needs before a visit is completed'),
    ).toBeVisible();
    expect(within(panel).getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(
      within(panel).queryByTestId('patient-quick-add-quick-fill'),
    ).not.toBeInTheDocument();
    expect(within(panel).queryByText('Create & add another')).not.toBeInTheDocument();
    expect(within(panel).getByTestId('patient-quick-add-first-name')).toHaveValue(
      'Priya',
    );
    expect(within(panel).getByTestId('patient-quick-add-last-name')).toHaveValue('Shah');
    // Both mobiles read "10 digits" here; the room's drawer says "primary · WhatsApp".
    expect(within(panel).getAllByText('10 digits')).toHaveLength(2);
    expect(within(panel).queryByText('primary · WhatsApp')).not.toBeInTheDocument();
  });

  it('registers the patient, counts the photos on their way, and hands it to the parent', async () => {
    const user = setUser();
    asRole('admin');
    const onPick = renderQuick();
    const panel = await drawer('patient-quick-add');
    await user.type(within(panel).getByTestId('patient-quick-add-mobile'), '9876500003');
    await user.click(within(panel).getByTestId('patient-quick-add-step-contact-next'));
    await user.upload(within(panel).getByTestId('patient-quick-add-photos-input'), [
      new File(['a'], 'a.jpg', { type: 'image/jpeg' }),
      new File(['b'], 'b.jpg', { type: 'image/jpeg' }),
    ]);
    await user.click(within(panel).getByTestId('patient-quick-add-save'));
    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
    expect(onPick.mock.calls[0]?.[0]).toMatchObject({ id: NEW_PATIENT_ID, seq: 3509 });
    expect(notifyMock.success).toHaveBeenCalledWith(
      'Priya Shah registered as patient #3509 · 2 photos uploading',
    );
  });

  it('offers "Use existing" for a mobile another patient has, and hands that patient over', async () => {
    const user = setUser();
    const onPick = renderQuick();
    const panel = await drawer('patient-quick-add');
    await user.type(within(panel).getByTestId('patient-quick-add-mobile'), DHARTI_DIGITS);
    await user.tab();
    const action = await within(panel).findByTestId('patient-quick-add-duplicate-action');
    expect(action).toHaveTextContent('Use existing');
    await user.click(action);
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: DHARTI.id, seq: 3508, name: 'Dharti Galani' }),
    );
    expect(createPatient).not.toHaveBeenCalled();
  });

  it('reopens a deleted file and hands that patient over (bug 20)', async () => {
    const removed = patientRecord({ id: 'pat_riya00000000000000000', seq: 2 });
    vi.mocked(findContactsByPhone).mockResolvedValue([
      { ...RIYA_PERSON, removedPatientId: removed.id, removedPatientNumber: 2 },
    ]);
    vi.mocked(restorePatient).mockResolvedValue(removed);
    asRole('owner');
    const user = setUser();
    const onPick = renderQuick(RIYA_PERSON.name);
    const panel = await drawer('patient-quick-add');
    await user.type(within(panel).getByTestId('patient-quick-add-mobile'), RIYA_DIGITS);
    await user.tab();
    await user.click(await within(panel).findByRole('button', { name: 'Reopen file' }));
    await waitFor(() => expect(onPick).toHaveBeenCalledWith(removed));
    expect(createPatient).not.toHaveBeenCalled();
  });

  it('starts from a booking’s prefill and raises the booking’s own toast (H:6039)', async () => {
    const user = setUser();
    const onPick = vi.fn();
    renderWithProviders(
      <PatientDrawer
        mode="quick"
        open
        prefill={{
          name: 'Riya Patel',
          phone: '+919876500004',
          types: ['lhr'],
          notes: 'Upper lip and chin',
        }}
        createdMessage={(patient) => `${patient.firstName} is now a patient`}
        onClose={vi.fn()}
        onPick={onPick}
      />,
    );
    const panel = await drawer('patient-quick-add');
    expect(within(panel).getByTestId('patient-quick-add-first-name')).toHaveValue('Riya');
    expect(within(panel).getByTestId('patient-quick-add-mobile')).toHaveValue(
      '98765 00004',
    );
    expect(within(panel).getByTestId('patient-quick-add-badges')).toHaveTextContent(
      'LHR',
    );
    await user.click(within(panel).getByTestId('patient-quick-add-save'));
    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
    expect(notifyMock.success).toHaveBeenCalledWith('Riya is now a patient');
    expect(lastCreate().fields).toMatchObject({
      types: ['lhr'],
      notes: 'Upper lip and chin',
    });
    expect(onPick.mock.calls[0]?.[0]).toMatchObject({
      types: ['lhr'],
      notes: 'Upper lip and chin',
    });
  });
});
