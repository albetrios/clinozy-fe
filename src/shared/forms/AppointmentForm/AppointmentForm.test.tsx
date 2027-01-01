import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setAppTimeZone } from '@/shared/api/app/app-time-zone.ts';
import {
  cancelAppointment,
  copyAppointment,
  createAppointment,
  fetchAppointmentSlots,
  moveAppointment,
  updateAppointment,
} from '@/shared/api/app/appointments-api.ts';
import type {
  AppointmentRow,
  AppointmentSlotDay,
} from '@/shared/api/app/appointments-contracts.ts';
import type { BranchOption } from '@/shared/api/app/branches-api.ts';
import {
  createContact,
  fetchContact,
  updateContact,
} from '@/shared/api/app/contacts-api.ts';
import type { Contact } from '@/shared/api/app/contacts-contracts.ts';
import {
  type DirectoryMember,
  type DirectoryRole,
  fetchRoleDirectory,
} from '@/shared/api/app/directory-api.ts';
import type { LeadRecord } from '@/shared/api/app/leads-contracts.ts';
import { CONFIRM_TEST_IDS } from '@/shared/components/ConfirmDialog/index.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useAppointment } from '@/shared/hooks/useAppointments/index.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import {
  fixtureActiveBranches,
  fixtureRoleDirectory,
  signInTestMember,
} from '@/tests/utils/app-shell-doubles.ts';
import {
  APPOINTMENT_NOW,
  APPOINTMENT_TODAY,
  APPOINTMENT_TOMORROW,
  appointmentRow,
  contactHit,
  DOCTOR_ARJUN,
  DOCTOR_NISHA,
  slotDay,
  teamDoctor,
  TEST_BRANCH_ID,
} from '@/tests/utils/appointment-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { fsi, lri } from '@/tests/utils/bidi-marks.ts';
import { EMPTY_CONTACT_PROFILE } from '@/tests/utils/contact-doubles.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

const viewport = vi.hoisted(() => ({ tier: 'desktop' as ViewportTier, width: 1440 }));
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => viewport.tier,
  readViewportTier: () => viewport.tier,
}));
vi.mock('@/shared/hooks/useViewportWidth/index.ts', () => ({
  useViewportWidth: () => viewport.width,
}));

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    undo: vi.fn(),
  },
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));

/** Whether the member may write to the person's stream (`contact_activity:create`). */
const stream = vi.hoisted(() => ({ reads: true, writes: true, readsContact: true }));
vi.mock('@/shared/hooks/useAppAccess/index.ts', () => ({
  useAppAccess: () => ({
    previewRole: null,
    can: () => true,
    canCode: (code: string) =>
      (code !== 'contact_activity:create' || stream.writes) &&
      (code !== 'contact_activity:read' || stream.reads) &&
      (code !== 'contact:read' || stream.readsContact),
    viewableSections: [],
    isResolved: true,
  }),
}));

/**
 * The clinozy-be the form runs against: the bookings, each day's free starts, the people, the
 * person's open lead and the team. Every write changes it, so the refetch shows the write.
 */
const world = vi.hoisted(() => ({
  appointments: [] as AppointmentRow[],
  slots: new Map<string, AppointmentSlotDay>(),
  contacts: [] as Contact[],
  lead: null as LeadRecord | null,
  team: [] as DirectoryMember[],
  /** The member's open branches (`GET /app/branches/my`), main first. */
  branches: [] as BranchOption[],
  /** The organization's roles (`GET /app/roles`). */
  roles: [] as DirectoryRole[],
  /** The signed-in member's membership; null when they have none here. */
  me: null as string | null,
}));

/** A new booking's id — #2870. */
const BOOKED_ID = 'appt_new000000000000000000';

vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => {
  const { appointmentRow: row, slotDay: day } =
    await import('@/tests/utils/appointment-doubles.ts');
  const { HttpError } = await import('@/shared/errors/HttpError.ts');
  const find = (id: string) => {
    const found = world.appointments.find((entry) => entry.id === id);
    if (!found) throw new HttpError('Not found', 404, `/app/appointments/${id}`, 'GET');
    return found;
  };
  const put = (next: AppointmentRow) => {
    world.appointments = [
      ...world.appointments.filter((entry) => entry.id !== next.id),
      next,
    ];
    return structuredClone(next);
  };
  const change = (id: string, patch: Partial<AppointmentRow>) =>
    put({ ...find(id), ...patch, updatedAt: new Date().toISOString() });
  const booked = (from: Partial<AppointmentRow>) => {
    const contact = world.contacts.find((entry) => entry.id === from.contactId);
    return put(
      row({
        ...from,
        id: 'appt_new000000000000000000',
        seq: 2870,
        person: {
          kind: 'contact',
          contactId: from.contactId ?? '',
          name: contact?.name ?? '',
          phone: contact?.primaryPhone ?? null,
          patientId: null,
          leadId: null,
          contactNumber: contact?.contactNumber ?? null,
        },
        leadId: null,
        doctor: world.team.find((member) => member.id === from.doctorId) ?? null,
        reminder: 'confirm_requested',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    );
  };
  const statusOf = {
    confirm: 'confirmed',
    'check-in': 'checked_in',
    complete: 'completed',
    'no-show': 'no_show',
    reinstate: 'scheduled',
    'undo-check-in': 'scheduled',
  } as const;
  return {
    ...(await importOriginal<object>()),
    fetchAppointment: vi.fn(async (id: string) => structuredClone(find(id))),
    fetchAppointmentSlots: vi.fn(
      async (params: { date: string }) =>
        world.slots.get(params.date) ??
        day(params.date, ['10:00', '10:30', '11:00', '14:00', '14:30']),
    ),
    createAppointment: vi.fn(
      async ({ input }: { input: Partial<AppointmentRow>; idempotencyKey: string }) =>
        booked(input),
    ),
    copyAppointment: vi.fn(
      async ({
        appointmentId,
        date,
        startTime,
      }: {
        appointmentId: string;
        date: string;
        startTime: string;
        idempotencyKey: string;
      }) => {
        const source = find(appointmentId);
        return booked({ ...source, date, startTime, copiedFromId: source.id });
      },
    ),
    updateAppointment: vi.fn(
      async ({
        appointmentId,
        fields,
      }: {
        appointmentId: string;
        fields: Partial<AppointmentRow>;
        expectedUpdatedAt: string;
        idempotencyKey: string;
      }) =>
        // A moved booking is Scheduled again (clinozy-be A5).
        change(appointmentId, {
          ...fields,
          ...(fields.date || fields.startTime ? { status: 'scheduled' } : {}),
        }),
    ),
    moveAppointment: vi.fn(
      async ({
        appointmentId,
        route,
      }: {
        appointmentId: string;
        route: keyof typeof statusOf;
        idempotencyKey: string;
      }) => change(appointmentId, { status: statusOf[route] }),
    ),
    cancelAppointment: vi.fn(
      async ({
        appointmentId,
        cancel,
      }: {
        appointmentId: string;
        cancel: { reason: AppointmentRow['cancelReason']; note: string | null };
        idempotencyKey: string;
      }) =>
        change(appointmentId, {
          status: 'cancelled',
          cancelReason: cancel.reason,
          cancelNote: cancel.note,
        }),
    ),
  };
});

vi.mock('@/shared/api/app/contacts-api.ts', async (importOriginal) => {
  const { HttpError } = await import('@/shared/errors/HttpError.ts');
  const find = (id: string) => {
    const found = world.contacts.find((entry) => entry.id === id);
    if (!found) throw new HttpError('Not found', 404, `/app/contacts/${id}`, 'GET');
    return found;
  };
  return {
    ...(await importOriginal<object>()),
    fetchContact: vi.fn(async (id: string) => structuredClone(find(id))),
    // Recent stays empty here: the who search's own suite covers it.
    fetchRecentContacts: vi.fn(async () => []),
    searchContacts: vi.fn(async (typed: string) =>
      structuredClone(
        world.contacts.filter((entry) =>
          entry.name.toLowerCase().includes(typed.trim().toLowerCase()),
        ),
      ),
    ),
    createContact: vi.fn(
      async ({
        fields,
      }: {
        fields: Pick<Contact, 'firstName' | 'lastName'> & {
          phones: { phone: string }[];
        };
        idempotencyKey: string;
      }) => {
        const [first] = world.contacts;
        if (!first) throw new Error('no contact to model one on');
        const created: Contact = {
          ...first,
          id: 'con_meera0000000000000000',
          contactNumber: 1300,
          firstName: fields.firstName,
          lastName: fields.lastName,
          name: [fields.firstName, fields.lastName].filter(Boolean).join(' '),
          primaryPhone: fields.phones[0]?.phone ?? '',
          openLeadId: null,
        };
        world.contacts = [...world.contacts, created];
        return structuredClone(created);
      },
    ),
    updateContact: vi.fn(
      async ({
        contactId,
        fields,
      }: {
        contactId: string;
        fields: Pick<Contact, 'firstName' | 'lastName'>;
        expectedUpdatedAt: string;
        idempotencyKey: string;
      }) => {
        const next: Contact = {
          ...find(contactId),
          firstName: fields.firstName,
          lastName: fields.lastName,
          name: [fields.firstName, fields.lastName].filter(Boolean).join(' '),
          updatedAt: new Date().toISOString(),
        };
        world.contacts = world.contacts.map((entry) =>
          entry.id === contactId ? next : entry,
        );
        return structuredClone(next);
      },
    ),
  };
});

vi.mock('@/shared/api/app/leads-api.ts', async (importOriginal) => {
  const { HttpError } = await import('@/shared/errors/HttpError.ts');
  return {
    ...(await importOriginal<object>()),
    fetchLead: vi.fn(async (id: string) => {
      if (world.lead?.id !== id) {
        throw new HttpError('Not found', 404, `/app/leads/${id}`, 'GET');
      }
      return structuredClone(world.lead);
    }),
  };
});

vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchTeamDirectory: vi.fn(async () => structuredClone(world.team)),
  fetchRoleDirectory: vi.fn(async () => structuredClone(world.roles)),
  fetchMemberNames: vi.fn(
    async (ids: readonly string[]) =>
      new Map(
        world.team
          .filter((member) => ids.includes(member.id))
          .map((member) => [member.id, member.name]),
      ),
  ),
}));

vi.mock('@/shared/api/app/branches-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchActiveBranches: vi.fn(async () => structuredClone(world.branches)),
}));

vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(async () => world.me),
}));

// The one offerings catalogue — "From offerings" and the chat's offering names: empty here.
vi.mock('@/shared/api/app/offerings-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllOfferings: vi.fn(async () => []),
}));

// The person's chat beside an Edit: a quiet stream.
vi.mock('@/shared/api/app/contact-activities-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchContactThread: vi.fn(async () => ({ thread: null, messages: [], authors: {} })),
  sendContactActivity: vi.fn(),
  resendContactActivity: vi.fn(),
  fetchContactMessagingStatus: vi.fn(async () => ({
    whatsappDown: false,
    isConnected: false,
  })),
  fetchContactTemplateValues: vi.fn(async () => ({
    clinicName: 'Cresence',
    address: '',
    mapsLink: '',
    reviewLink: '',
    freeSlots: [],
  })),
}));

import { fetchAllOfferings } from '@/shared/api/app/offerings-api.ts';
import type { OfferingRecord } from '@/shared/api/app/offerings-contracts.ts';
import { offeringRecord } from '@/tests/utils/offering-doubles.ts';

import { APPOINTMENT_FORM_TEST_IDS as IDS } from './appointment-form.constants.ts';
import type {
  AppointmentFormMode,
  AppointmentFormPrefill,
} from './appointment-form-model.ts';
import { AppointmentForm, type AppointmentFormProps } from './AppointmentForm.tsx';

const NEW = IDS.createDrawer;
const EDIT = IDS.drawer;

/** Riya Mehta as `GET /app/contacts/:contact_id` reads her — a lead, no patient file. */
const RIYA: Contact = {
  ...EMPTY_CONTACT_PROFILE,
  ...contactHit(),
  phones: [{ phone: '+919825011241', isPrimary: true, isOnWhatsapp: true }],
};

/** Riya's open lead: #2371, Contacted. */
const RIYA_LEAD: LeadRecord = {
  id: 'lead_riya00000000000000000',
  leadNumber: 2371,
  contactId: RIYA.id,
  person: null,
  name: 'Riya Mehta',
  phone: '+919825011241',
  patientId: null,
  status: 'contacted',
  source: 'instagram',
  interests: ['clinical'],
  kind: 'enquiry',
  retargetReason: null,
  ownerId: DOCTOR_NISHA.id,
  involvedIds: [],
  heldUntil: null,
  followUpAt: null,
  branchId: null,
  notes: null,
  lastActivityAt: null,
  isAwaitingReply: false,
  createdAt: '2026-09-30T10:00:00.000Z',
  updatedAt: '2026-09-30T10:00:00.000Z',
};

/** Riya's booking — #2861, a Scheduled consultation with Dr. Nisha tomorrow at 10:30. */
const BOOKING = appointmentRow();

function setUser() {
  return userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
}

/** A booking's form as the Appointments page opens it: the id first, the booking once read. */
function BookingForm({
  id,
  mode = 'edit',
  ...props
}: { id: string; mode?: AppointmentFormMode } & Partial<AppointmentFormProps>) {
  const { data } = useAppointment(id);
  return (
    <AppointmentForm
      open
      mode={mode}
      appointmentId={id}
      appointment={data}
      onClose={() => undefined}
      {...props}
    />
  );
}

function renderNew(props: Partial<AppointmentFormProps> = {}) {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  const view = renderWithProviders(
    <AppointmentForm open mode="create" onClose={onClose} onSaved={onSaved} {...props} />,
  );
  return { ...view, onSaved, onClose };
}

/** Open a booking in Edit — `world` holds it. */
function renderBooking(
  booking: AppointmentRow,
  props: Partial<AppointmentFormProps> = {},
) {
  world.appointments = [booking];
  const onSaved = vi.fn();
  const onCopy = vi.fn();
  const view = renderWithProviders(
    <BookingForm id={booking.id} onSaved={onSaved} onCopy={onCopy} {...props} />,
  );
  return { ...view, onSaved, onCopy };
}

/** The form once its draft has started. */
async function form(drawer: string) {
  const panel = await screen.findByTestId(drawer);
  await within(panel).findByTestId(IDS.form);
  return panel;
}

/** Opens step 2, Date & time, unless it is the open card already (one card is open at a time). */
function openSlotStep(panel: HTMLElement) {
  if (within(panel).getByTestId(IDS.slot).getAttribute('data-open') === 'true') return;
  act(() => within(panel).getByTestId(IDS.slotToggle).click());
}

/** A free start on the grid, by its time — step 2 opened first. */
async function slotAt(panel: HTMLElement, time: string) {
  openSlotStep(panel);
  return waitFor(() => {
    const slot = within(panel)
      .queryAllByTestId(IDS.slotTime)
      .find((button) => button.getAttribute('data-time') === time);
    if (!slot) throw new Error(`no free start at ${time}`);
    return slot;
  });
}

/** A day of the booking calendar, by its date. */
function calendarDay(calendar: HTMLElement, iso: string): HTMLElement {
  const day = within(calendar)
    .getAllByTestId(IDS.calendarDay)
    .find((button) => button.dataset.day === iso);
  if (!day) throw new Error(`no calendar day ${iso}`);
  return day;
}

/** The fixture world's main branch — what a New booking files under. */
let mainBranchId = '';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(APPOINTMENT_NOW);
  viewport.tier = 'desktop';
  viewport.width = 1440;
  vi.resetAllMocks();
  stream.reads = true;
  stream.writes = true;
  stream.readsContact = true;
  world.appointments = [];
  world.slots = new Map();
  world.contacts = [structuredClone(RIYA)];
  world.lead = structuredClone(RIYA_LEAD);
  world.branches = await fixtureActiveBranches();
  world.roles = await fixtureRoleDirectory();
  world.me = null;
  // Both doctors work at every branch — the branch rules have their own tests below.
  const everywhere = [TEST_BRANCH_ID, ...world.branches.map((branch) => branch.id)];
  world.team = [DOCTOR_NISHA, DOCTOR_ARJUN].map((member) => ({
    ...member,
    branchIds: everywhere,
  }));
  signInTestMember();
  const [main] = world.branches;
  mainBranchId = main?.id ?? '';
});
afterEach(() => {
  vi.useRealTimers();
  useOrganizationStore.getState().clearOrganization();
});

describe('AppointmentForm — the consultation’s fee (fix-visit-bill D2)', () => {
  const PROMISE = 'Consultation fee is added to the invoice at checkout';
  const PICK = 'Pick the consultation fee on the bill at checkout';
  const FEE = offeringRecord({
    id: 'off_consult',
    name: 'Consultation',
    category: 'consultation',
    branchIds: [],
  });
  const SENIOR = { ...FEE, id: 'off_senior', name: 'Senior consultation' };

  it('promises the fee while the offerings load, and with one on the branch’s list', async () => {
    let answer: (rows: OfferingRecord[]) => void = vi.fn();
    vi.mocked(fetchAllOfferings).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderNew();
    const panel = await form(NEW);
    expect(within(panel).getByText(PROMISE)).toBeVisible();
    await act(async () => answer([FEE, { ...SENIOR, isActive: false }]));
    expect(within(panel).getByText(PROMISE)).toBeVisible();
  });

  it('promises nothing at a branch that lists no consultation', async () => {
    vi.mocked(fetchAllOfferings).mockResolvedValue([]);
    renderNew();
    const panel = await form(NEW);
    await waitFor(() =>
      expect(within(panel).queryByText(PROMISE)).not.toBeInTheDocument(),
    );
    expect(within(panel).queryByText(PICK)).not.toBeInTheDocument();
  });

  it('says to pick it with several on the list', async () => {
    vi.mocked(fetchAllOfferings).mockResolvedValue([FEE, SENIOR]);
    renderNew();
    const panel = await form(NEW);
    expect(await within(panel).findByText(PICK)).toBeVisible();
    expect(within(panel).queryByText(PROMISE)).not.toBeInTheDocument();
  });

  it('keeps the promise for a booking that names its own among several', async () => {
    vi.mocked(fetchAllOfferings).mockResolvedValue([FEE, SENIOR]);
    renderBooking({ ...BOOKING, offeringId: SENIOR.id });
    const panel = await form(EDIT);
    await waitFor(() => expect(fetchAllOfferings).toHaveBeenCalled());
    await act(async () => undefined);
    expect(within(panel).getByText(PROMISE)).toBeVisible();
    expect(within(panel).queryByText(PICK)).not.toBeInTheDocument();
  });
});

describe('AppointmentForm — New (KICKOFF §6.4)', () => {
  it('opens on the person search, step 1 open and the grid on today, "Pick a time" at 50%', async () => {
    renderNew();
    const panel = await form(NEW);
    expect(within(panel).getByTestId(`${NEW}-title`)).toHaveTextContent(
      'New appointment',
    );
    expect(
      within(panel).getByText('Only free slots are offered · past times are locked'),
    ).toBeVisible();
    expect(within(panel).getByTestId(IDS.whoSearch)).toHaveAttribute(
      'placeholder',
      'Search patient or lead by name, phone, ID',
    );
    expect(within(panel).getByTestId(IDS.details)).toHaveAttribute('data-open', 'true');
    // One card open at a time: Date & time waits, collapsed, behind "Next".
    expect(within(panel).getByTestId(IDS.slot)).toHaveAttribute('data-open', 'false');
    expect(within(panel).getByTestId(IDS.slot)).toHaveTextContent('Not filled yet');
    // The first of the team is the doctor until one is picked.
    expect(within(panel).getByTestId(IDS.doctor)).toHaveAccessibleName(/Nisha Shah/);
    const next = within(panel).getByTestId(IDS.detailsNext);
    expect(next).toHaveTextContent('Next: Date & time →');
    act(() => next.click());
    expect(within(panel).getByTestId(IDS.details)).toHaveAttribute('data-open', 'false');
    expect(within(panel).getByTestId(IDS.slot)).toHaveAttribute('data-open', 'true');
    expect(within(panel).getByTestId(`${IDS.quickDate}-today`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const save = within(panel).getByTestId(`${NEW}-save`);
    expect(save).toHaveTextContent('Pick a time');
    expect(save).toHaveAttribute('data-incomplete', 'true');
    expect(save).toBeEnabled();
    expect(await axeForDialog(panel)).toHaveNoViolations();
  });

  it('asks before a typed New appointment is thrown away; an untouched one just closes (bug 69)', async () => {
    const user = setUser();
    const untouched = renderNew();
    await user.click(within(await form(NEW)).getByTestId(`${NEW}-dismiss`));
    expect(screen.queryByText('Discard changes?')).not.toBeInTheDocument();
    untouched.unmount();

    renderNew();
    const panel = await form(NEW);
    await user.type(within(panel).getByTestId(IDS.reason), 'Red rash since Friday');
    await user.click(within(panel).getByTestId(`${NEW}-dismiss`));
    expect(await screen.findByText('Discard changes?')).toBeVisible();
    await user.click(screen.getByText('Keep editing'));
    expect(within(await form(NEW)).getByTestId(IDS.reason)).toHaveValue(
      'Red rash since Friday',
    );
  });

  it('asks before a new person half typed in the quick add is lost (bug 69)', async () => {
    const user = setUser();
    renderNew();
    const panel = await form(NEW);
    await user.click(within(panel).getByTestId(IDS.whoCreate));
    await user.type(within(panel).getByTestId(`${IDS.who}-quick-add-name`), 'Meera');
    await user.click(within(panel).getByTestId(`${NEW}-dismiss`));
    expect(await screen.findByText('Discard changes?')).toBeVisible();
  });

  it('"Connected lead" asks before the typed form is left', async () => {
    const user = setUser();
    const { onClose } = renderNew();
    const panel = await form(NEW);
    await user.type(within(panel).getByTestId(IDS.whoSearch), 'Riya');
    await user.click(await within(panel).findByTestId(IDS.whoHit));
    await user.type(within(panel).getByTestId(IDS.reason), 'Rash');
    await user.click(await within(panel).findByTestId(IDS.connectedLead));
    expect(await screen.findByText('Discard changes?')).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByTestId(CONFIRM_TEST_IDS.accept));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it('asks for the person first: "Pick who the appointment is for"', async () => {
    const user = setUser();
    renderNew();
    const panel = await form(NEW);
    await user.click(within(panel).getByTestId(`${NEW}-save`));
    expect(notifyMock.warning).toHaveBeenCalledWith('Pick who the appointment is for');
    expect(createAppointment).not.toHaveBeenCalled();
  });

  it('reads the doctor’s free starts for the day at the branch, one row per hour', async () => {
    world.slots.set(
      '2026-10-05',
      slotDay('2026-10-05', ['09:30', '10:00', '10:30', '15:00']),
    );
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    await slotAt(panel, '15:00');
    expect(fetchAppointmentSlots).toHaveBeenLastCalledWith({
      date: '2026-10-05',
      branchId: mainBranchId,
      doctorId: DOCTOR_NISHA.id,
      durationMin: 20,
      step: 30,
    });
    const hours = within(panel).getAllByTestId(IDS.slotHour);
    expect(hours.map((hour) => within(hour).getAllByTestId(IDS.slotTime).length)).toEqual(
      [1, 2, 1],
    );
    expect(
      within(panel)
        .getAllByTestId(IDS.slotTime)
        .map((slot) => slot.textContent),
    ).toEqual([':30', ':00', ':30', ':00']);
    expect(within(panel).queryByTestId(IDS.slotHint)).not.toBeInTheDocument();
  });

  it('names the hour rows on the picked 24-hour clock', async () => {
    useLocaleStore.setState({ hourCycle: 'h23' });
    try {
      world.slots.set('2026-10-05', slotDay('2026-10-05', ['09:30', '16:00']));
      renderNew({ prefill: { date: '2026-10-05' } });
      const panel = await form(NEW);
      await slotAt(panel, '16:00');
      const [morning, afternoon] = within(panel).getAllByTestId(IDS.slotHour);
      expect(morning).toHaveTextContent(/^09:30$/);
      expect(afternoon).toHaveTextContent(/^16:00$/);
      expect(within(panel).getByRole('radiogroup', { name: '16:00' })).toBeVisible();
    } finally {
      cleanup();
      useLocaleStore.setState({ hourCycle: 'auto' });
    }
  });

  it('asks the grid again for a new doctor, length or step', async () => {
    const user = setUser();
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    await slotAt(panel, '10:00');
    // Step 1 again (Date & time folds away), then back to the grid.
    await user.click(within(panel).getByTestId(IDS.detailsToggle));
    await user.click(within(panel).getByTestId(IDS.doctor));
    await user.click(
      await screen.findByTestId(`${IDS.doctor}-option-${DOCTOR_ARJUN.id}`),
    );
    await user.click(within(panel).getByTestId(`${IDS.length}-45`));
    await user.click(within(panel).getByTestId(IDS.detailsNext));
    await user.click(within(within(panel).getByTestId(IDS.slotStep)).getByText('15 min'));
    await waitFor(() =>
      expect(fetchAppointmentSlots).toHaveBeenLastCalledWith({
        date: '2026-10-05',
        branchId: mainBranchId,
        doctorId: DOCTOR_ARJUN.id,
        durationMin: 45,
        step: 15,
      }),
    );
  });

  it('says why a day is closed, in place of the grid', async () => {
    const user = setUser();
    world.slots.set(
      '2026-10-05',
      slotDay('2026-10-05', [], { closedReason: 'holiday', closedLabel: 'Diwali' }),
    );
    world.slots.set(
      '2026-10-06',
      slotDay('2026-10-06', [], { closedReason: 'doctor_off', closedLabel: null }),
    );
    world.slots.set('2026-10-07', slotDay('2026-10-07', []));
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    openSlotStep(panel);
    const hint = await within(panel).findByTestId(IDS.slotHint);
    await waitFor(() =>
      expect(hint).toHaveTextContent('Closed for Diwali · pick another date'),
    );
    expect(within(panel).queryAllByTestId(IDS.slotTime)).toHaveLength(0);
    const calendar = within(panel).getByTestId(IDS.calendar);
    const day = (iso: string) => calendarDay(calendar, iso);
    await user.click(day('2026-10-06'));
    await waitFor(() =>
      expect(within(panel).getByTestId(IDS.slotHint)).toHaveTextContent(
        'The doctor is off on this day · pick another date or doctor',
      ),
    );
    // An open day with every start taken.
    await user.click(day('2026-10-07'));
    await waitFor(() =>
      expect(within(panel).getByTestId(IDS.slotHint)).toHaveTextContent(
        'No times to book on this day · pick another date',
      ),
    );
  });

  it('picks the day on the month grid: past days off, "‹" off on this month, the pick in sky', async () => {
    const user = setUser();
    renderNew();
    const panel = await form(NEW);
    openSlotStep(panel);
    const calendar = within(panel).getByTestId(IDS.calendar);
    expect(calendar).toHaveAccessibleName('Calendar');
    const day = (iso: string) => calendarDay(calendar, iso);
    expect(day('2026-10-02')).toBeDisabled();
    expect(day(APPOINTMENT_TODAY)).toHaveAttribute('data-day-state', 'selected');
    expect(within(calendar).getByTestId(IDS.calendarPrevious)).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await user.click(day('2026-10-09'));
    expect(day('2026-10-09')).toHaveAttribute('data-day-state', 'selected');
    expect(day(APPOINTMENT_TODAY)).toHaveAttribute('data-day-state', 'today');
    expect(within(panel).getByTestId(`${IDS.quickDate}-today`)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await user.click(within(calendar).getByTestId(IDS.calendarNext));
    expect(within(calendar).getByRole('status')).toHaveTextContent('November 2026');
    expect(within(calendar).getByTestId(IDS.calendarPrevious)).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  it('finds a contact, picks a free start and books it: "Book <day>, <time>"', async () => {
    const user = setUser();
    const { onSaved } = renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    await user.type(within(panel).getByTestId(IDS.whoSearch), 'Riya');
    await user.click(await within(panel).findByTestId(IDS.whoHit));
    expect(within(panel).getByTestId(IDS.whoCard)).toHaveTextContent('Riya Mehta');
    // Her open lead, as its chip.
    expect(await within(panel).findByTestId(IDS.connectedLead)).toHaveTextContent(
      '#2371 · Contacted',
    );
    await user.click(await slotAt(panel, '10:30'));
    const save = within(panel).getByTestId(`${NEW}-save`);
    // "Book <day>, <time>" — the day and the time each isolated in the label.
    expect(save).toHaveTextContent(`Book ${fsi('Mon, 5 Oct')}, ${fsi('10:30 am')}`);
    expect(save).not.toHaveAttribute('data-incomplete');
    await user.click(save);
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(createAppointment).toHaveBeenCalledExactlyOnceWith({
      input: {
        contactId: RIYA.id,
        branchId: mainBranchId,
        doctorId: DOCTOR_NISHA.id,
        type: 'consultation',
        serviceLabel: 'Consultation',
        offeringId: null,
        durationMin: 20,
        date: '2026-10-05',
        startTime: '10:30',
        reason: null,
        notes: null,
      },
      idempotencyKey: expect.any(String),
    });
    expect(onSaved.mock.calls[0]?.[0]).toMatchObject({
      kind: 'created',
      appointment: { id: BOOKED_ID, date: '2026-10-05', startTime: '10:30' },
    });
    expect(notifyMock.success).toHaveBeenCalledWith(
      // Three open branches: the toast names the one it was booked at (bug 201).
      expect.stringMatching(/^Booked #2870 at Adajan · .* · confirm request queued$/),
    );
  });

  it('creates a contact the search did not find, then books them — the save waits for ten digits', async () => {
    const user = setUser();
    const { onSaved } = renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    await user.type(within(panel).getByTestId(IDS.whoSearch), 'Meera Iyer');
    await user.click(await within(panel).findByTestId(IDS.whoCreate));
    // The quick add, its mobile left empty: the card's own field still takes it.
    await user.click(within(panel).getByTestId(`${IDS.who}-quick-add-submit`));
    const card = within(panel).getByTestId(IDS.whoCard);
    expect(card).toHaveTextContent('Meera Iyer');
    expect(card).toHaveTextContent('New contact · add their mobile to book');
    await user.click(await slotAt(panel, '11:00'));
    await user.click(within(panel).getByTestId(`${NEW}-save`));
    expect(notifyMock.warning).toHaveBeenCalledWith('Mobile needs 10 digits');
    expect(createContact).not.toHaveBeenCalled();
    await user.type(within(panel).getByTestId(IDS.whoMobile), '9811122233');
    expect(within(panel).getByTestId(IDS.whoMobile)).toHaveValue('98111 22233');
    await user.click(within(panel).getByTestId(`${NEW}-save`));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(createContact).toHaveBeenCalledExactlyOnceWith({
      fields: expect.objectContaining({
        firstName: 'Meera',
        lastName: 'Iyer',
        phones: [{ phone: '+919811122233', isOnWhatsapp: true }],
      }),
      idempotencyKey: expect.any(String),
    });
    expect(createAppointment).toHaveBeenCalledWith({
      input: expect.objectContaining({
        contactId: 'con_meera0000000000000000',
        startTime: '11:00',
      }),
      idempotencyKey: expect.any(String),
    });
  });

  it('starts from a `who=` contact, read by its id', async () => {
    renderNew({ prefill: { whoId: RIYA.id } });
    const panel = await form(NEW);
    expect(fetchContact).toHaveBeenCalledWith(RIYA.id);
    expect(within(panel).getByTestId(IDS.whoCard)).toHaveTextContent('Riya Mehta');
    expect(within(panel).queryByTestId(IDS.whoSearch)).not.toBeInTheDocument();
  });

  it('ignores a `who=` that names no contact, and opens on the search', async () => {
    renderNew({ prefill: { whoId: RIYA_LEAD.id } });
    const panel = await form(NEW);
    expect(within(panel).getByTestId(IDS.whoSearch)).toBeVisible();
    expect(within(panel).queryByTestId(IDS.whoCard)).not.toBeInTheDocument();
    expect(fetchContact).not.toHaveBeenCalled();
  });

  it('starts step 1 collapsed from the lead chat, with the booking’s service and reason', async () => {
    renderNew({
      prefill: {
        whoId: RIYA.id,
        collapsed: true,
        type: 'treatment',
        serviceLabel: 'LHR Treatment',
        durationMin: 20,
        reason: 'Is laser safe for dark skin?',
      },
    });
    const panel = await form(NEW);
    expect(within(panel).getByTestId(IDS.whoCard)).toHaveTextContent('Riya Mehta');
    const details = within(panel).getByTestId(IDS.details);
    expect(details).toHaveAttribute('data-open', 'false');
    expect(details).toHaveTextContent('LHR Treatment');
    expect(details).toHaveTextContent('Is laser safe for dark skin?');
    expect(within(panel).getByTestId(IDS.slot)).toHaveAttribute('data-open', 'true');
  });

  it('copies a booking: same person and service, today, no time — "Copied" once — and books it as a copy', async () => {
    const user = setUser();
    // Booked at the branch a New form files under, so the copy goes as is.
    const source = appointmentRow({ branchId: mainBranchId });
    world.appointments = [source];
    const { onSaved } = renderNew({ prefill: { copyOf: source.id } });
    const panel = await form(NEW);
    expect(within(panel).getByTestId(IDS.whoCard)).toHaveTextContent('Riya Mehta');
    expect(within(panel).getByTestId(IDS.details)).toHaveTextContent('Consultation');
    expect(within(panel).getByTestId(IDS.details)).toHaveAttribute('data-open', 'false');
    expect(within(panel).getByTestId(`${IDS.quickDate}-today`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(panel).getByTestId(`${NEW}-save`)).toHaveTextContent('Pick a time');
    expect(notifyMock.success).toHaveBeenCalledExactlyOnceWith(
      'Copied · pick a date and time',
    );
    await user.click(await slotAt(panel, '14:00'));
    await user.click(within(panel).getByTestId(`${NEW}-save`));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(copyAppointment).toHaveBeenCalledExactlyOnceWith({
      appointmentId: source.id,
      date: APPOINTMENT_TODAY,
      startTime: '14:00',
      idempotencyKey: expect.any(String),
    });
    expect(createAppointment).not.toHaveBeenCalled();
  });

  it('copies a booking from a branch the member cannot book at to their one open branch — never stuck', async () => {
    const user = setUser();
    world.branches = world.branches.filter((branch) => branch.id === mainBranchId);
    const source = appointmentRow({ branchId: 'brn_elsewhere0000000000' });
    world.appointments = [source];
    const { onSaved } = renderNew({ prefill: { copyOf: source.id } });
    const panel = await form(NEW);
    await user.click(await slotAt(panel, '14:00'));
    expect(vi.mocked(fetchAppointmentSlots).mock.lastCall?.[0].branchId).toBe(
      mainBranchId,
    );
    await user.click(within(panel).getByTestId(`${NEW}-save`));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(createAppointment).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        input: expect.objectContaining({ branchId: mainBranchId }),
      }),
    );
  });

  it("keeps a copied booking's own branch — its slots and the copy are that branch's", async () => {
    const user = setUser();
    // An open branch of the member's, not the one a New booking starts at (a branch they cannot
    // book at starts the copy there instead — "never stuck" above).
    const otherBranchId =
      world.branches.find((branch) => branch.id !== mainBranchId)?.id ?? '';
    const source = appointmentRow({ branchId: otherBranchId });
    world.appointments = [source];
    const { onSaved } = renderNew({ prefill: { copyOf: source.id } });
    const panel = await form(NEW);
    await user.click(await slotAt(panel, '14:00'));
    expect(fetchAppointmentSlots).toHaveBeenLastCalledWith(
      expect.objectContaining({ branchId: otherBranchId }),
    );
    await user.click(within(panel).getByTestId(`${NEW}-save`));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(copyAppointment).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ appointmentId: source.id, startTime: '14:00' }),
    );
    expect(createAppointment).not.toHaveBeenCalled();
  });
});

describe('AppointmentForm — Edit (KICKOFF §6.4)', () => {
  it('opens a booking with its tiles, "Save changes" off until something changes, and the chat', async () => {
    renderBooking(BOOKING);
    const panel = await form(EDIT);
    expect(within(panel).getByTestId(`${EDIT}-title`)).toHaveTextContent(
      `Appointment ${lri('#2861')}`,
    );
    expect(within(panel).getByTestId(IDS.statusTile('scheduled'))).toHaveAttribute(
      'data-step',
      'current',
    );
    expect(within(panel).getByTestId(IDS.statusTile('confirmed'))).toHaveAttribute(
      'data-step',
      'upcoming',
    );
    // Check-in waits for the visit day.
    expect(within(panel).getByTestId(IDS.statusTile('checked_in'))).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(panel).getByTestId(`${EDIT}-save`)).toBeDisabled();
    expect(within(panel).getByTestId(IDS.chat)).toBeInTheDocument();
    expect(await within(panel).findByTestId('chat-textarea')).toBeInTheDocument();
    expect(await axeForDialog(panel)).toHaveNoViolations();
  });

  // QA-07's pattern: a member who reads the stream but may not write it had a composer the server
  // refused.
  // Decided with the owner: a member who may not read the person's stream sees no chat at all.
  it('opens a booking without the chat for a member who may not read the person’s stream', async () => {
    stream.reads = false;
    renderBooking(BOOKING);
    const panel = await form(EDIT);
    expect(within(panel).getByTestId(`${EDIT}-title`)).toHaveTextContent(
      `Appointment ${lri('#2861')}`,
    );
    expect(within(panel).queryByTestId(IDS.chat)).not.toBeInTheDocument();
  });

  it('holds Send WhatsApp in the chat until the details are read, then logs a call for a person not on WhatsApp (bug 22)', async () => {
    let answer: (contact: Contact) => void = () => {};
    vi.mocked(fetchContact).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderBooking(BOOKING);
    const panel = await form(EDIT);
    expect(await within(panel).findByTestId('chat-send')).toBeDisabled();
    await act(async () =>
      answer({
        ...RIYA,
        phones: [{ phone: '+919825011241', isPrimary: true, isOnWhatsapp: false }],
      }),
    );
    await waitFor(() =>
      expect(within(panel).getByTestId('chat-send')).toHaveTextContent('Log call'),
    );
    expect(within(panel).getByTestId('chat-send')).toBeEnabled();
  });

  it('limit 22-c: offers WhatsApp in the chat, without a toast, when the details cannot be read', async () => {
    vi.mocked(fetchContact).mockRejectedValue(
      new HttpError('Not found', 404, `/app/contacts/${RIYA.id}`, 'GET'),
    );
    renderBooking(BOOKING);
    const panel = await form(EDIT);
    const send = await within(panel).findByTestId('chat-send');
    await waitFor(() => expect(fetchContact).toHaveBeenCalled());
    await waitFor(() => expect(send).toBeEnabled());
    expect(send).toHaveTextContent('Send WhatsApp');
    expect(notifyMock.error).not.toHaveBeenCalled();
  });

  it('shows the chat without a composer to a member who may not write to the person', async () => {
    stream.writes = false;
    renderBooking(BOOKING);
    const panel = await form(EDIT);
    const chat = within(panel).getByTestId(IDS.chat);
    // The thread is read — its divider is up — and has no composer under it.
    expect(await within(chat).findByTestId('chat-thread-divider')).toBeInTheDocument();
    expect(within(chat).queryByTestId('chat-textarea')).not.toBeInTheDocument();
  });

  it('confirms through the confirm route — no field is sent', async () => {
    const user = setUser();
    const { onSaved } = renderBooking(BOOKING);
    const panel = await form(EDIT);
    await user.click(within(panel).getByTestId(IDS.statusTile('confirmed')));
    expect(within(panel).getByTestId(IDS.statusTile('confirmed'))).toHaveAttribute(
      'data-step',
      'current',
    );
    const save = within(panel).getByTestId(`${EDIT}-save`);
    expect(save).toHaveTextContent('Save changes');
    await user.click(save);
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(moveAppointment).toHaveBeenCalledExactlyOnceWith({
      appointmentId: BOOKING.id,
      route: 'confirm',
      idempotencyKey: expect.any(String),
    });
    expect(updateAppointment).not.toHaveBeenCalled();
    expect(onSaved.mock.calls[0]?.[0]).toMatchObject({
      kind: 'updated',
      appointment: { id: BOOKING.id, status: 'confirmed' },
    });
    expect(notifyMock.success).toHaveBeenCalledWith('Riya Mehta → Confirmed');
  });

  it('moves a Confirmed booking: the Rescheduled note asks to confirm again, "Move to …" sends the new start', async () => {
    const user = setUser();
    const confirmed = appointmentRow({ status: 'confirmed' });
    // The booking still holds 10:30 — the server lists the other starts.
    world.slots.set(
      APPOINTMENT_TOMORROW,
      slotDay(APPOINTMENT_TOMORROW, ['10:00', '11:00', '11:30']),
    );
    const { onSaved } = renderBooking(confirmed);
    const panel = await form(EDIT);
    await user.click(await slotAt(panel, '11:00'));
    expect(within(panel).getByTestId(IDS.rescheduled)).toHaveTextContent(
      /^Rescheduled · was .* · needs confirming again/,
    );
    expect(within(panel).getByTestId(IDS.statusTile('scheduled'))).toHaveAttribute(
      'data-step',
      'current',
    );
    const save = within(panel).getByTestId(`${EDIT}-save`);
    expect(save).toHaveTextContent(/^Move to /);
    await user.click(save);
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(updateAppointment).toHaveBeenCalledExactlyOnceWith({
      appointmentId: confirmed.id,
      fields: { startTime: '11:00' },
      expectedUpdatedAt: confirmed.updatedAt,
      idempotencyKey: expect.any(String),
    });
    // The server sets a moved booking back to Scheduled itself.
    expect(moveAppointment).not.toHaveBeenCalled();
    expect(notifyMock.success).toHaveBeenCalledWith(
      expect.stringMatching(/^#2861 moved to /),
    );
  });

  it('checks a booking in from the tiles on its day — step 1 folds, the save checks in, Undo undoes it', async () => {
    const user = setUser();
    const today = appointmentRow({ date: APPOINTMENT_TODAY, startTime: '09:30' });
    const { onSaved } = renderBooking(today);
    const panel = await form(EDIT);
    expect(within(panel).getByTestId(IDS.details)).toHaveAttribute('data-open', 'true');
    await user.click(within(panel).getByTestId(IDS.statusTile('checked_in')));
    expect(within(panel).getByTestId(IDS.details)).toHaveAttribute('data-open', 'false');
    await user.click(within(panel).getByTestId(`${EDIT}-save`));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(moveAppointment).toHaveBeenCalledExactlyOnceWith({
      appointmentId: today.id,
      route: 'check-in',
      idempotencyKey: expect.any(String),
    });
    expect(notifyMock.undo).toHaveBeenCalledWith(
      'Riya Mehta → Checked in',
      expect.objectContaining({ onUndo: expect.any(Function) }),
    );
    const [, options] = notifyMock.undo.mock.lastCall ?? [];
    act(() => options.onUndo());
    await waitFor(() =>
      expect(moveAppointment).toHaveBeenLastCalledWith({
        appointmentId: today.id,
        route: 'undo-check-in',
        idempotencyKey: expect.any(String),
      }),
    );
  });

  it('keeps Date & time locked after check-in, with its summary', async () => {
    const user = setUser();
    renderBooking(
      appointmentRow({
        date: APPOINTMENT_TODAY,
        startTime: '08:30',
        status: 'checked_in',
      }),
    );
    const panel = await form(EDIT);
    const slot = within(panel).getByTestId(IDS.slot);
    expect(slot).toHaveAttribute('data-open', 'false');
    expect(slot).toHaveTextContent('locked after check-in');
    expect(within(panel).getByTestId(IDS.details)).toHaveAttribute('data-open', 'false');
    await user.click(within(panel).getByTestId(IDS.slotToggle));
    expect(notifyMock.info).toHaveBeenCalledWith(
      'Date & time are locked once the patient is checked in',
      // Pressing it again replaces the toast.
      { id: 'appointment-slot-locked' },
    );
    expect(fetchAppointmentSlots).not.toHaveBeenCalled();
  });

  it('cancels the visit with the form’s reasons — its toast’s Undo reinstates it', async () => {
    const user = setUser();
    renderBooking(BOOKING);
    const panel = await form(EDIT);
    await user.click(within(panel).getByTestId(IDS.cancelVisit));
    const confirm = await screen.findByTestId(CONFIRM_TEST_IDS.dialog);
    expect(confirm).toHaveTextContent('Cancel this appointment?');
    await user.click(within(confirm).getByText('Patient cancelled'));
    await user.click(screen.getByTestId(CONFIRM_TEST_IDS.accept));
    await waitFor(() =>
      expect(cancelAppointment).toHaveBeenCalledExactlyOnceWith({
        appointmentId: BOOKING.id,
        cancel: { reason: 'patient_asked', note: null },
        idempotencyKey: expect.any(String),
      }),
    );
    const banner = await within(await form(EDIT)).findByTestId(IDS.cancelled);
    expect(banner).toHaveTextContent('Patient asked · slot released · reminders stopped');
    expect(within(banner).getByTestId(IDS.restore)).toBeEnabled();
    expect(notifyMock.undo).toHaveBeenCalledWith(
      'Appointment #2861 cancelled',
      expect.objectContaining({ onUndo: expect.any(Function) }),
    );
    const [, options] = notifyMock.undo.mock.lastCall ?? [];
    act(() => options.onUndo());
    await waitFor(() =>
      expect(moveAppointment).toHaveBeenCalledWith({
        appointmentId: BOOKING.id,
        route: 'reinstate',
        idempotencyKey: expect.any(String),
      }),
    );
  });

  it.each([
    ['scheduled', true],
    ['confirmed', true],
    ['checked_in', false],
    ['completed', false],
    ['no_show', false],
  ] as const)(
    'offers Cancel visit on a %s booking only while the server takes it (bug 36): %s',
    async (status, offered) => {
      renderBooking(appointmentRow({ status }));
      const panel = await form(EDIT);
      expect(within(panel).queryAllByTestId(IDS.cancelVisit)).toHaveLength(
        offered ? 1 : 0,
      );
    },
  );

  it('confirms a Confirmed visit moved to another time through the tiles (bug 32)', async () => {
    const user = setUser();
    renderBooking(appointmentRow({ status: 'confirmed' }));
    const panel = await form(EDIT);
    await user.click(within(panel).getByTestId(IDS.slotToggle));
    await user.click(await slotAt(panel, '11:00'));
    const confirmed = within(panel).getByTestId(IDS.statusTile('confirmed'));
    expect(confirmed).toHaveAttribute('aria-checked', 'false');
    await user.click(confirmed);
    await user.click(within(panel).getByTestId(`${EDIT}-save`));
    await waitFor(() =>
      expect(moveAppointment).toHaveBeenCalledWith(
        expect.objectContaining({ route: 'confirm' }),
      ),
    );
  });

  it('wraps the four steps two by two while the form is narrow, never cut (bug 78)', async () => {
    renderBooking(BOOKING);
    const panel = await form(EDIT);
    const tile = within(panel).getByTestId(IDS.statusTile('checked_in'));
    expect(tile.parentElement).toHaveClass('grid-cols-2', '@lg:grid-cols-4');
    expect(within(tile).getByText('Checked in')).not.toHaveClass('truncate');
  });

  it('keeps an "Other" reason’s note with the cancel', async () => {
    const user = setUser();
    renderBooking(BOOKING);
    const panel = await form(EDIT);
    await user.click(within(panel).getByTestId(IDS.cancelVisit));
    const confirm = await screen.findByTestId(CONFIRM_TEST_IDS.dialog);
    await user.click(within(confirm).getByText('Other'));
    await user.type(within(confirm).getByTestId(CONFIRM_TEST_IDS.note), 'Moved to Pune');
    await user.click(screen.getByTestId(CONFIRM_TEST_IDS.accept));
    await waitFor(() =>
      expect(cancelAppointment).toHaveBeenCalledWith(
        expect.objectContaining({ cancel: { reason: 'other', note: 'Moved to Pune' } }),
      ),
    );
    expect(await within(await form(EDIT)).findByTestId(IDS.cancelled)).toHaveTextContent(
      'Moved to Pune · slot released · reminders stopped',
    );
  });

  it('restores a cancelled booking while its time is ahead', async () => {
    const user = setUser();
    renderBooking(appointmentRow({ status: 'cancelled', cancelReason: 'unreachable' }));
    const panel = await form(EDIT);
    expect(within(panel).getByTestId(IDS.cancelled)).toHaveTextContent(
      'Could not reach patient · slot released · reminders stopped',
    );
    await user.click(within(panel).getByTestId(IDS.restore));
    await waitFor(() =>
      expect(moveAppointment).toHaveBeenCalledExactlyOnceWith({
        appointmentId: BOOKING.id,
        route: 'reinstate',
        idempotencyKey: expect.any(String),
      }),
    );
    expect(notifyMock.success).toHaveBeenCalledWith(
      'Appointment restored · reminder goes out again',
    );
    // Scheduled again once read back: the banner goes.
    await waitFor(() =>
      expect(within(panel).queryByTestId(IDS.cancelled)).not.toBeInTheDocument(),
    );
  });

  it('opens Reschedule with its title and "Move to …" once a new slot is picked', async () => {
    const user = setUser();
    renderBooking(BOOKING, { mode: 'reschedule' });
    const panel = await form(EDIT);
    expect(within(panel).getByTestId(`${EDIT}-title`)).toHaveTextContent(
      `Reschedule ${lri('#2861')}`,
    );
    await user.click(await slotAt(panel, '11:00'));
    expect(within(panel).getByTestId(`${EDIT}-save`)).toHaveTextContent(/^Move to /);
  });

  it('names a doctor who is not active and offers no time until another is picked (bug 33)', async () => {
    const user = setUser();
    world.team = [DOCTOR_ARJUN];
    const inactive = 'This doctor is not active · pick another doctor';
    vi.mocked(fetchAppointmentSlots).mockImplementation(async (params) =>
      params.doctorId === DOCTOR_ARJUN.id
        ? slotDay(params.date, ['11:00'])
        : slotDay(params.date, [], {
            closedReason: 'doctor_inactive',
            closedLabel: null,
          }),
    );
    renderBooking(BOOKING, { mode: 'reschedule' });
    const panel = await form(EDIT);
    // It opens on the step that holds the doctor, not on a day without times.
    expect(await within(panel).findByTestId(IDS.doctorInactive)).toHaveTextContent(
      inactive,
    );
    await user.click(within(panel).getByTestId(`${EDIT}-save`));
    expect(notifyMock.warning).toHaveBeenCalledWith(inactive);
    expect(updateAppointment).not.toHaveBeenCalled();
    openSlotStep(panel);
    expect(await within(panel).findByTestId(IDS.slotHint)).toHaveTextContent(inactive);
    expect(within(panel).queryAllByTestId(IDS.slotTime)).toHaveLength(0);

    await user.click(within(panel).getByTestId(IDS.detailsToggle));
    await user.click(within(panel).getByTestId(IDS.doctor));
    await user.click(
      await screen.findByTestId(`${IDS.doctor}-option-${DOCTOR_ARJUN.id}`),
    );
    expect(within(panel).queryByTestId(IDS.doctorInactive)).toBeNull();
    openSlotStep(panel);
    expect(await slotAt(panel, '11:00')).toBeEnabled();
  });

  it('moves a visit to another branch: its free starts, then the save (bug 30)', async () => {
    const user = setUser();
    renderBooking({
      ...BOOKING,
      status: 'confirmed',
      roomId: 'brm_room',
      machineId: null,
    });
    const panel = await form(EDIT);
    await user.click(await within(panel).findByTestId(IDS.branch));
    await user.click(await screen.findByTestId(`${IDS.branch}-option-${mainBranchId}`));
    // The time went with the old branch.
    expect(within(panel).getByTestId(`${EDIT}-save`)).toHaveTextContent(/^Pick a time/);

    await user.click(await slotAt(panel, '10:30'));
    // Asked for the new branch, without the room it leaves behind.
    expect(vi.mocked(fetchAppointmentSlots).mock.lastCall?.[0]).toMatchObject({
      branchId: mainBranchId,
      excludeAppointmentId: BOOKING.id,
    });
    expect(vi.mocked(fetchAppointmentSlots).mock.lastCall?.[0]).not.toHaveProperty(
      'roomId',
      'brm_room',
    );
    await user.click(within(panel).getByTestId(`${EDIT}-save`));
    await waitFor(() =>
      expect(updateAppointment).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ fields: { branchId: mainBranchId, roomId: null } }),
      ),
    );
  });

  it('offers no other branch once the visit is checked in', async () => {
    renderBooking({ ...BOOKING, status: 'checked_in' });
    const panel = await form(EDIT);
    await within(panel)
      .findByTestId(IDS.doctor)
      .catch(() => null);
    expect(within(panel).queryByTestId(IDS.branch)).toBeNull();
  });

  it('reads without Edit: no Copy, no Cancel visit, nothing to save', async () => {
    renderBooking(BOOKING, { readOnly: true });
    const panel = await form(EDIT);
    expect(within(panel).queryByTestId(IDS.copy)).not.toBeInTheDocument();
    expect(within(panel).queryByTestId(IDS.cancelVisit)).not.toBeInTheDocument();
    expect(within(panel).queryByTestId(`${EDIT}-save`)).not.toBeInTheDocument();
    expect(within(panel).getByTestId(IDS.whoCard)).toBeVisible();
  });

  it('saves the person’s name inline on their contact — "applies everywhere"', async () => {
    const user = setUser();
    renderBooking(BOOKING);
    const panel = await form(EDIT);
    const card = within(panel).getByTestId(IDS.whoCard);
    await user.hover(within(card).getAllByRole('button')[0]!);
    const contact = await screen.findByRole('dialog', { name: 'Contact' });
    await user.click(within(contact).getByRole('button', { name: 'Edit contact' }));
    const name = within(panel).getByTestId(IDS.whoEditName);
    await user.clear(name);
    await user.type(name, 'Riya Patel');
    await user.click(within(panel).getByTestId(IDS.whoEditSave));
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith(
        'Contact updated · applies everywhere',
      ),
    );
    expect(updateContact).toHaveBeenCalledExactlyOnceWith({
      contactId: RIYA.id,
      fields: expect.objectContaining({
        firstName: 'Riya',
        lastName: 'Patel',
        phones: [{ phone: '+919825011241', isOnWhatsapp: true }],
      }),
      expectedUpdatedAt: RIYA.updatedAt,
      idempotencyKey: expect.any(String),
    });
    expect(within(panel).getByTestId(IDS.whoCard)).toHaveTextContent('Riya Patel');
  });

  it('a new name leaves the numbers as saved — a landline, and one changed meanwhile', async () => {
    const user = setUser();
    const phones = [
      { phone: '+912812345678', isPrimary: true, isOnWhatsapp: false },
      { phone: '+919099055120', isPrimary: false, isOnWhatsapp: true },
    ];
    // The booking still shows the number the person had when it was read.
    world.contacts = [{ ...RIYA, primaryPhone: '+912812345678', phones }];
    renderBooking(BOOKING);
    const panel = await form(EDIT);
    const card = within(panel).getByTestId(IDS.whoCard);
    await user.hover(within(card).getAllByRole('button')[0]!);
    const contact = await screen.findByRole('dialog', { name: 'Contact' });
    await user.click(within(contact).getByRole('button', { name: 'Edit contact' }));
    await user.type(within(panel).getByTestId(IDS.whoEditName), ' Patel');
    await user.click(within(panel).getByTestId(IDS.whoEditSave));
    await waitFor(() => expect(updateContact).toHaveBeenCalledOnce());
    expect(vi.mocked(updateContact).mock.calls[0]?.[0].fields.phones).toEqual([
      { phone: '+912812345678', isOnWhatsapp: false },
      { phone: '+919099055120', isOnWhatsapp: true },
    ]);
  });

  describe('the contact’s name, saved from the booking', () => {
    const typePerson = async (
      user: ReturnType<typeof setUser>,
      edit: { name?: string; mobile?: string },
    ) => {
      renderBooking(BOOKING);
      const panel = await form(EDIT);
      const card = within(panel).getByTestId(IDS.whoCard);
      await user.hover(within(card).getAllByRole('button')[0]!);
      const contact = await screen.findByRole('dialog', { name: 'Contact' });
      await user.click(within(contact).getByRole('button', { name: 'Edit contact' }));
      const fields = { [IDS.whoEditName]: edit.name, [IDS.whoEditMobile]: edit.mobile };
      for (const [id, typed] of Object.entries(fields)) {
        if (!typed) continue;
        await user.clear(within(panel).getByTestId(id));
        await user.type(within(panel).getByTestId(id), typed);
      }
      return panel;
    };
    const editPerson = async (
      user: ReturnType<typeof setUser>,
      edit: Parameters<typeof typePerson>[1],
    ) => {
      const panel = await typePerson(user, edit);
      await user.click(within(panel).getByTestId(IDS.whoEditSave));
      await waitFor(() => expect(updateContact).toHaveBeenCalledOnce());
      return vi.mocked(updateContact).mock.calls[0]?.[0].fields;
    };
    /** What a colleague saved after the booking was read. */
    const savedMeanwhile = (firstName: string, lastName: string | null) => {
      world.contacts = [
        {
          ...RIYA,
          firstName,
          lastName,
          name: [firstName, lastName].filter(Boolean).join(' '),
        },
      ];
    };

    it('goes back as just read when only the mobile changes — a colleague’s, whole', async () => {
      savedMeanwhile('Mary Ann', 'Smith');
      const fields = await editPerson(setUser(), { mobile: '9876500001' });
      expect(fields).toMatchObject({
        firstName: 'Mary Ann',
        lastName: 'Smith',
        phones: [{ phone: '+919876500001' }],
      });
    });

    it('typed here over a colleague’s newer one, asks first: the next Save goes ahead', async () => {
      const user = setUser();
      savedMeanwhile('Ria', 'Mehta');
      const panel = await typePerson(user, { name: 'Riya Patel' });
      const name = () => within(panel).getByTestId(IDS.whoEditName);
      const save = () => user.click(within(panel).getByTestId(IDS.whoEditSave));
      await save();
      await waitFor(() =>
        expect(name()).toHaveAccessibleDescription(
          `The saved name is now: ${fsi('Ria Mehta')}`,
        ),
      );
      expect(name()).toHaveValue('Riya Patel');
      expect(name()).toBeValid();
      expect(updateContact).not.toHaveBeenCalled();

      // They changed it again meanwhile: it is said again.
      savedMeanwhile('Riah', 'Mehta');
      await save();
      await waitFor(() =>
        expect(name()).toHaveAccessibleDescription(
          `The saved name is now: ${fsi('Riah Mehta')}`,
        ),
      );
      expect(updateContact).not.toHaveBeenCalled();

      await save();
      await waitFor(() => expect(updateContact).toHaveBeenCalledOnce());
      expect(vi.mocked(updateContact).mock.calls[0]?.[0].fields).toMatchObject({
        firstName: 'Riya',
        lastName: 'Patel',
      });
      await waitFor(() => expect(within(panel).queryByTestId(IDS.whoEdit)).toBeNull());
    });

    it('asks nothing when both typed the same name', async () => {
      savedMeanwhile('Riya', 'Patel');
      const fields = await editPerson(setUser(), { name: 'Riya Patel' });
      expect(fields).toMatchObject({ firstName: 'Riya', lastName: 'Patel' });
    });

    it('keeps a first name of two words when only the last name is corrected', async () => {
      savedMeanwhile('Mary Ann', 'Smith');
      const user = setUser();
      const panel = await typePerson(user, { name: 'Mary Ann Patel' });
      const save = within(panel).getByTestId(IDS.whoEditSave);
      await user.click(save);
      await within(panel).findByText(/The saved name is now/);
      await user.click(save);
      await waitFor(() => expect(updateContact).toHaveBeenCalledOnce());
      expect(vi.mocked(updateContact).mock.calls[0]?.[0].fields).toMatchObject({
        firstName: 'Mary Ann',
        lastName: 'Patel',
      });
    });
  });

  it('hands Copy to the host', async () => {
    const user = setUser();
    const { onCopy } = renderBooking(BOOKING);
    const panel = await form(EDIT);
    await user.click(within(panel).getByTestId(IDS.copy));
    expect(onCopy).toHaveBeenCalledWith(expect.objectContaining({ id: BOOKING.id }));
  });

  it('turns a Copy into a New form itself when the host has none', async () => {
    const user = setUser();
    world.appointments = [BOOKING];
    renderWithProviders(<BookingForm id={BOOKING.id} onCopy={undefined} />);
    const panel = await form(EDIT);
    await user.click(within(panel).getByTestId(IDS.copy));
    const copy = await form(NEW);
    expect(within(copy).getByTestId(`${NEW}-title`)).toHaveTextContent('New appointment');
    expect(within(copy).getByTestId(IDS.whoCard)).toHaveTextContent('Riya Mehta');
  });
});

describe('AppointmentForm — the width (KICKOFF §6.4)', () => {
  it('keeps the drawer inside the window at 820px, so the floating × shows', async () => {
    viewport.width = 820;
    renderBooking(BOOKING);
    const panel = await form(EDIT);
    expect(panel.style.getPropertyValue('--drawer-panel-width')).toBe('764px');
    expect(within(panel).getByTestId(`${EDIT}-close`)).toBeInTheDocument();
  });

  it('drops the chat on a phone', async () => {
    viewport.tier = 'phone';
    viewport.width = 375;
    renderBooking(BOOKING);
    const panel = await form(EDIT);
    expect(within(panel).queryByTestId(IDS.chat)).not.toBeInTheDocument();
  });
});

describe('AppointmentForm — a booking that has to be tried again (WF-01)', () => {
  /** A refusal in clinozy-be's error envelope. */
  const refusal = (path: string, reason: string, detail: string) =>
    new HttpError(detail, 409, path, 'POST', { error: { reason, detail } });

  it('books a new person whose slot was just taken on another slot — as the contact the first try made', async () => {
    const user = setUser();
    const makeContact = vi.mocked(createContact).getMockImplementation();
    if (!makeContact) throw new Error('createContact has no world implementation');
    // clinozy-be: the person's number, sent again, is that contact's now (CT3).
    vi.mocked(createContact)
      .mockImplementationOnce(makeContact)
      .mockRejectedValue(
        refusal(
          '/app/contacts',
          'contact_phone_exists',
          '+919811122233 is already on Meera Iyer (C-1300)',
        ),
      );
    vi.mocked(createAppointment).mockRejectedValueOnce(
      refusal(
        '/app/appointments',
        'slot_taken',
        'The doctor is already booked at this time',
      ),
    );
    const { onSaved } = renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    await user.type(within(panel).getByTestId(IDS.whoSearch), 'Meera Iyer');
    await user.click(await within(panel).findByTestId(IDS.whoCreate));
    await user.type(
      within(panel).getByTestId(`${IDS.who}-quick-add-mobile`),
      '9811122233',
    );
    await user.click(within(panel).getByTestId(`${IDS.who}-quick-add-submit`));
    await user.click(await slotAt(panel, '11:00'));
    await user.click(within(panel).getByTestId(`${NEW}-save`));
    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith('Just taken · pick another slot'),
    );
    // The card is that contact now, not "New contact · add their mobile to book".
    await waitFor(() =>
      expect(within(panel).getByTestId(IDS.whoCard)).not.toHaveTextContent('New contact'),
    );
    await user.click(await slotAt(panel, '14:00'));
    await user.click(within(panel).getByTestId(`${NEW}-save`));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(createContact).toHaveBeenCalledOnce();
    expect(
      vi
        .mocked(createAppointment)
        .mock.calls.map(([vars]) => [vars.input.contactId, vars.input.startTime]),
    ).toEqual([
      ['con_meera0000000000000000', '11:00'],
      ['con_meera0000000000000000', '14:00'],
    ]);
  });
});

describe('AppointmentForm — the grid of a booking being moved (WF-02)', () => {
  it('asks a Reschedule’s grid without the booking itself: its start is offered, and again after another day', async () => {
    const user = setUser();
    // clinozy-be: the booking (10:30, 20 min) blocks 10:15–10:45 — unless it is the one moved.
    vi.mocked(fetchAppointmentSlots).mockImplementation(async (params) =>
      slotDay(
        params.date,
        params.excludeAppointmentId === BOOKING.id
          ? ['10:00', '10:15', '10:30', '10:45', '11:00']
          : ['10:00', '11:00'],
      ),
    );
    renderBooking(BOOKING, { mode: 'reschedule' });
    const panel = await form(EDIT);
    await waitFor(() =>
      expect(fetchAppointmentSlots).toHaveBeenCalledWith(
        expect.objectContaining({ date: BOOKING.date, excludeAppointmentId: BOOKING.id }),
      ),
    );
    expect(await slotAt(panel, '10:30')).toHaveAttribute('aria-checked', 'true');
    await user.click(await slotAt(panel, '10:45')); // overlaps only itself
    expect(within(panel).getByTestId(`${EDIT}-save`)).toHaveTextContent(/^Move to /);
    const calendar = within(panel).getByTestId(IDS.calendar);
    await user.click(calendarDay(calendar, '2026-10-06'));
    await user.click(calendarDay(calendar, BOOKING.date));
    await user.click(await slotAt(panel, '10:30'));
    expect(within(panel).getByTestId(`${EDIT}-save`)).not.toHaveTextContent(
      'Pick a time',
    );
  });

  it('asks a moved booking’s grid with its room and machine: a start another booking holds them at is never offered', async () => {
    const user = setUser();
    const held = appointmentRow({
      roomId: 'room_laser00000000000000',
      machineId: 'mach_diode00000000000000',
    });
    // clinozy-be: the laser room is booked at 14:00 by another doctor — busy only when asked.
    vi.mocked(fetchAppointmentSlots).mockImplementation(async (params) =>
      slotDay(
        params.date,
        params.roomId === held.roomId ? ['10:30', '11:00'] : ['10:30', '11:00', '14:00'],
      ),
    );
    renderBooking(held, { mode: 'reschedule' });
    const panel = await form(EDIT);
    await waitFor(() =>
      expect(fetchAppointmentSlots).toHaveBeenCalledWith(
        expect.objectContaining({
          excludeAppointmentId: held.id,
          roomId: held.roomId,
          machineId: held.machineId,
        }),
      ),
    );
    await slotAt(panel, '11:00');
    const offered = within(panel)
      .queryAllByTestId(IDS.slotTime)
      .map((button) => button.getAttribute('data-time'));
    expect(offered).not.toContain('14:00');
    await user.click(await slotAt(panel, '11:00'));
    expect(within(panel).getByTestId(`${EDIT}-save`)).toHaveTextContent(/^Move to /);
  });

  it('asks a Copy that books as is with its source’s room; a New booking with none', async () => {
    const source = appointmentRow({
      branchId: mainBranchId,
      roomId: 'room_laser00000000000000',
    });
    world.appointments = [source];
    renderNew({ prefill: { copyOf: source.id } });
    await slotAt(await form(NEW), '14:00');
    expect(fetchAppointmentSlots).toHaveBeenLastCalledWith(
      expect.objectContaining({ roomId: source.roomId }),
    );
    expect(fetchAppointmentSlots).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ excludeAppointmentId: expect.anything() }),
    );
  });

  it('asks a New booking’s grid with no booking left out', async () => {
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    await slotAt(panel, '11:00');
    expect(
      vi
        .mocked(fetchAppointmentSlots)
        .mock.calls.every(
          ([params]) =>
            params.excludeAppointmentId === undefined &&
            params.roomId === undefined &&
            params.machineId === undefined,
        ),
    ).toBe(true);
  });
});

/** The prefill the page hands over — the path first, its search a moment later. */
const latePage: { setPrefill: (prefill: AppointmentFormPrefill) => void } = {
  setPrefill: () => undefined,
};

function LatePrefillForm({ start }: { start: AppointmentFormPrefill }) {
  const [prefill, setPrefill] = useState(start);
  useEffect(() => {
    latePage.setPrefill = setPrefill;
  }, []);
  return <AppointmentForm open mode="create" prefill={prefill} onClose={vi.fn()} />;
}

describe('AppointmentForm — a clicked Day spot whose time arrives late (bug 114)', () => {
  it('fills in the clicked time once it arrives — the last spot clicked wins', async () => {
    renderWithProviders(<LatePrefillForm start={{ date: '2026-10-05' }} />);
    const panel = await form(NEW);
    const save = within(panel).getByTestId(`${NEW}-save`);
    expect(save).toHaveTextContent(/^Pick a time/);
    act(() => latePage.setPrefill({ date: '2026-10-05', time: '14:00' }));
    expect(save).toHaveTextContent(`Book ${fsi('Mon, 5 Oct')}, ${fsi('2:00 pm')}`);
    act(() => latePage.setPrefill({ date: '2026-10-05', time: '14:30' }));
    expect(save).toHaveTextContent(`Book ${fsi('Mon, 5 Oct')}, ${fsi('2:30 pm')}`);
  });

  it('never replaces a time the desk already picked', async () => {
    const user = setUser();
    renderWithProviders(<LatePrefillForm start={{ date: '2026-10-05' }} />);
    const panel = await form(NEW);
    await user.click(await slotAt(panel, '10:30'));
    act(() => latePage.setPrefill({ date: '2026-10-05', time: '14:00' }));
    expect(within(panel).getByTestId(`${NEW}-save`)).toHaveTextContent(
      `Book ${fsi('Mon, 5 Oct')}, ${fsi('10:30 am')}`,
    );
  });
});

describe('AppointmentForm — a longer visit than its picked time holds (bug 118)', () => {
  /** The doctor's free starts: a 60-minute visit no longer fits at 14:30 (the day ends at 15:00). */
  const startsFor = (minutes: number) =>
    minutes >= 60
      ? ['10:00', '10:30', '14:00']
      : ['10:00', '10:30', '11:00', '14:00', '14:30'];

  async function pickThenLengthen(time: string) {
    const user = setUser();
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    await user.click(await slotAt(panel, time));
    await user.click(within(panel).getByTestId(IDS.detailsToggle));
    await user.click(within(panel).getByTestId(`${IDS.length}-60`));
    return within(panel).getByTestId(`${NEW}-save`);
  }

  it('clears a time the longer visit no longer fits: "Pick a time"', async () => {
    vi.mocked(fetchAppointmentSlots).mockImplementation(async (params) =>
      slotDay(params.date, startsFor(params.durationMin)),
    );
    const save = await pickThenLengthen('14:30');
    await waitFor(() => expect(save).toHaveTextContent(/^Pick a time/));
    // Said, not only shown: the time went, and why.
    expect(notifyMock.info).toHaveBeenCalledWith(
      '2:30 pm no longer fits a 60-minute visit · pick a time',
      { id: 'appointment-time-cleared' },
    );
  });

  it('checks a clicked time off the grid’s step against a finer grid (18:45 on 30-minute rows)', async () => {
    const user = setUser();
    vi.mocked(fetchAppointmentSlots).mockImplementation(async (params) => {
      if (params.step === 15) {
        return slotDay(
          params.date,
          params.durationMin >= 60 ? ['14:00', '14:15'] : ['14:00', '14:15', '14:45'],
        );
      }
      return slotDay(params.date, ['14:00']);
    });
    renderNew({ prefill: { date: '2026-10-05', time: '14:45' } });
    const panel = await form(NEW);
    await user.click(within(panel).getByTestId(`${IDS.length}-60`));
    await waitFor(() =>
      expect(fetchAppointmentSlots).toHaveBeenCalledWith(
        expect.objectContaining({ durationMin: 60, step: 15 }),
      ),
    );
    await waitFor(() =>
      expect(within(panel).getByTestId(`${NEW}-save`)).toHaveTextContent(/^Pick a time/),
    );
  });

  it('checks a clicked time that arrives after the length changed (bugs 114 and 118)', async () => {
    const user = setUser();
    vi.mocked(fetchAppointmentSlots).mockImplementation(async (params) =>
      slotDay(params.date, startsFor(params.durationMin)),
    );
    renderWithProviders(<LatePrefillForm start={{ date: '2026-10-05' }} />);
    const panel = await form(NEW);
    await user.click(within(panel).getByTestId(`${IDS.length}-60`));
    act(() => latePage.setPrefill({ date: '2026-10-05', time: '14:30' }));
    await waitFor(() =>
      expect(within(panel).getByTestId(`${NEW}-save`)).toHaveTextContent(/^Pick a time/),
    );
  });

  it('keeps a time the longer visit still fits', async () => {
    vi.mocked(fetchAppointmentSlots).mockImplementation(async (params) =>
      slotDay(params.date, startsFor(params.durationMin)),
    );
    const save = await pickThenLengthen('14:00');
    await waitFor(() =>
      expect(fetchAppointmentSlots).toHaveBeenLastCalledWith(
        expect.objectContaining({ durationMin: 60 }),
      ),
    );
    await act(async () => undefined);
    expect(save).toHaveTextContent(`Book ${fsi('Mon, 5 Oct')}, ${fsi('2:00 pm')}`);
  });

  it('judges only the new length’s starts — never the old ones still on screen', async () => {
    let answer: (day: AppointmentSlotDay) => void = vi.fn();
    vi.mocked(fetchAppointmentSlots).mockImplementation((params) =>
      params.durationMin >= 60
        ? new Promise((resolve) => {
            answer = resolve;
          })
        : Promise.resolve(slotDay(params.date, startsFor(params.durationMin))),
    );
    const save = await pickThenLengthen('14:30');
    await waitFor(() =>
      expect(fetchAppointmentSlots).toHaveBeenLastCalledWith(
        expect.objectContaining({ durationMin: 60 }),
      ),
    );
    // Slow internet: the longer visit's starts are still on their way.
    expect(save).toHaveTextContent(`Book ${fsi('Mon, 5 Oct')}, ${fsi('2:30 pm')}`);
    act(() => answer(slotDay('2026-10-05', startsFor(60))));
    await waitFor(() => expect(save).toHaveTextContent(/^Pick a time/));
  });
});

describe('AppointmentForm — a checked-in visit (bug 156)', () => {
  const checkedIn = appointmentRow({
    date: APPOINTMENT_TODAY,
    startTime: '08:30',
    status: 'checked_in',
  });

  it('fixes type, doctor and length with the reason on screen — a note still saves', async () => {
    const user = setUser();
    const { onSaved } = renderBooking(checkedIn);
    const panel = await form(EDIT);
    await user.click(within(panel).getByTestId(IDS.detailsToggle));
    expect(within(panel).getByTestId(IDS.detailsLocked)).toHaveTextContent(
      'This visit has started · type, treatment, doctor and length can no longer change',
    );
    expect(within(panel).getByTestId(`${IDS.type}-treatment`)).toBeDisabled();
    expect(within(panel).getByTestId(IDS.doctor)).toBeDisabled();
    expect(within(panel).getByTestId(`${IDS.length}-60`)).toBeDisabled();
    await user.type(within(panel).getByTestId(IDS.notes), 'Wants a peel');
    await user.click(within(panel).getByTestId(`${EDIT}-save`));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(updateAppointment).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ fields: { notes: 'Wants a peel' } }),
    );
  });
});

describe('AppointmentForm — the clinic’s treatments (bugs 105, 203)', () => {
  it('never offers the built-in twin of a treatment the clinic switched off (bug 105)', async () => {
    const user = setUser();
    vi.mocked(fetchAllOfferings).mockResolvedValue([
      offeringRecord({ id: 'off_hydra', name: 'Hydrafacial', isActive: false }),
    ]);
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    await user.click(within(panel).getByTestId(`${IDS.type}-treatment`));
    await waitFor(() => expect(fetchAllOfferings).toHaveBeenCalled());
    await act(async () => undefined);
    await user.click(within(panel).getByTestId(IDS.treatment));
    await screen.findByTestId(`${IDS.treatment}-option-common:Peel`);
    expect(
      screen.queryByTestId(`${IDS.treatment}-option-common:Hydrafacial`),
    ).not.toBeInTheDocument();
  });

  it('shows a visit’s switched-off treatment by name and keeps it when a note is saved (bug 203)', async () => {
    const user = setUser();
    vi.mocked(fetchAllOfferings).mockResolvedValue([
      offeringRecord({
        id: 'off_milk',
        name: 'Milk facial',
        durationMin: 45,
        isActive: false,
      }),
    ]);
    const { onSaved } = renderBooking({
      ...BOOKING,
      type: 'treatment',
      serviceLabel: 'Milk facial',
      offeringId: 'off_milk',
      durationMin: 45,
      endTime: '11:15',
    });
    const panel = await form(EDIT);
    await waitFor(() =>
      expect(within(panel).getByTestId(IDS.treatment)).toHaveTextContent(
        'Milk facial (not sold any more)',
      ),
    );
    await user.type(within(panel).getByTestId(IDS.notes), 'Bring the patch test');
    await user.click(within(panel).getByTestId(`${EDIT}-save`));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(updateAppointment).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ fields: { notes: 'Bring the patch test' } }),
    );
  });

  it('says an old visit’s treatment sold at another branch is “not sold at this branch”, and keeps it (bug 198)', async () => {
    vi.mocked(fetchAllOfferings).mockResolvedValue([
      offeringRecord({
        id: 'off_milk',
        name: 'Milk facial',
        durationMin: 45,
        branchIds: ['brn_elsewhere0000000000'],
      }),
    ]);
    renderBooking({
      ...BOOKING,
      type: 'treatment',
      serviceLabel: 'Milk facial',
      offeringId: 'off_milk',
      durationMin: 45,
      endTime: '11:15',
    });
    const panel = await form(EDIT);
    await waitFor(() =>
      expect(within(panel).getByTestId(IDS.treatment)).toHaveTextContent(
        'Milk facial (not sold at this branch)',
      ),
    );
    expect(within(panel).getByTestId(IDS.treatment)).not.toHaveTextContent('any more');
  });

  it('asks for the treatment again in a Copy of a visit whose treatment is switched off (bug 203)', async () => {
    const user = setUser();
    vi.mocked(fetchAllOfferings).mockResolvedValue([
      offeringRecord({ id: 'off_milk', name: 'Milk facial', isActive: false }),
    ]);
    const source = appointmentRow({
      branchId: mainBranchId,
      type: 'treatment',
      serviceLabel: 'Milk facial',
      offeringId: 'off_milk',
      durationMin: 45,
    });
    world.appointments = [source];
    renderNew({ prefill: { copyOf: source.id } });
    const panel = await form(NEW);
    await waitFor(() => expect(fetchAllOfferings).toHaveBeenCalled());
    await user.click(within(panel).getByTestId(IDS.detailsToggle));
    await waitFor(() =>
      expect(within(panel).getByTestId(IDS.treatment)).toHaveTextContent(
        'Pick a treatment',
      ),
    );
    await user.click(await slotAt(panel, '14:00'));
    await user.click(within(panel).getByTestId(`${NEW}-save`));
    expect(notifyMock.warning).toHaveBeenCalledWith('Pick a treatment');
    expect(copyAppointment).not.toHaveBeenCalled();
    expect(createAppointment).not.toHaveBeenCalled();
  });
});

describe('AppointmentForm — today is the clinic’s, once its zone is known (time zone review)', () => {
  /** 23:00 in India: already the next day in a clinic 14 hours ahead of UTC. */
  const LATE_EVENING = new Date('2026-10-03T17:30:00Z');
  afterEach(() => {
    setAppTimeZone('Asia/Kolkata');
  });

  it('moves an untouched New form to the clinic’s today when its zone arrives', async () => {
    vi.setSystemTime(LATE_EVENING);
    renderNew();
    const panel = await form(NEW);
    openSlotStep(panel);
    await waitFor(() =>
      expect(fetchAppointmentSlots).toHaveBeenLastCalledWith(
        expect.objectContaining({ date: '2026-10-03' }),
      ),
    );
    act(() => {
      setAppTimeZone('Pacific/Kiritimati');
    });
    await waitFor(() =>
      expect(fetchAppointmentSlots).toHaveBeenLastCalledWith(
        expect.objectContaining({ date: '2026-10-04' }),
      ),
    );
    expect(within(panel).getByTestId(`${IDS.quickDate}-today`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('keeps a day the desk picked', async () => {
    const user = setUser();
    vi.setSystemTime(LATE_EVENING);
    renderNew();
    const panel = await form(NEW);
    openSlotStep(panel);
    await user.click(within(panel).getByTestId(`${IDS.quickDate}-next-week`));
    act(() => {
      setAppTimeZone('Pacific/Kiritimati');
    });
    await act(async () => undefined);
    expect(vi.mocked(fetchAppointmentSlots).mock.lastCall?.[0]).toMatchObject({
      date: '2026-10-10',
    });
  });
});

describe('AppointmentForm — the branch and who can be booked there (bugs 198, 199, 201, 202)', () => {
  /** The three open branches of the fixture clinic, main first: Adajan, then Varachha and Vesu. */
  const branchIdOf = (name: string) =>
    world.branches.find((branch) => branch.name === name)?.id ?? '';
  const OWNER_ROLE_ID = 'rol_owner000000000000000';
  const DESK_ROLE_ID = 'rol_desk0000000000000000';
  const ACCOUNTANT_ROLE_ID = 'rol_accountant0000000000';
  /** Aarti the accountant — first of the team by name, and no doctor. */
  const ACCOUNTANT = teamDoctor({
    id: 'mem_aarti0000000000000000',
    name: 'Aarti Accounts',
    initials: 'AA',
    roleIds: [ACCOUNTANT_ROLE_ID],
  });
  /** Farah at the front desk. */
  const DESK = teamDoctor({
    id: 'mem_farah0000000000000000',
    name: 'Farah Desk',
    initials: 'FD',
    roleIds: [DESK_ROLE_ID],
  });
  /** Dr. Nitin — a doctor at Vesu only. */
  const NITIN = teamDoctor({
    id: 'mem_nitin0000000000000000',
    name: 'Nitin Rao',
    initials: 'NR',
  });
  /** The owner — a doctor in a small clinic, bookable at every branch without working there. */
  const OWNER = teamDoctor({
    id: 'mem_owner0000000000000000',
    name: 'Owen Owner',
    initials: 'OO',
    roleIds: [OWNER_ROLE_ID],
    branchIds: [],
  });

  /** The clinic: the accountant, the desk and Nisha at every branch; Nitin at Vesu; the owner. */
  function clinic() {
    const every = world.branches.map((branch) => branch.id);
    world.roles = [
      ...world.roles,
      {
        id: OWNER_ROLE_ID,
        name: 'Owner',
        tone: 'sky',
        isSystem: true,
        isLocked: true,
        preset: 'owner',
      },
      {
        id: DESK_ROLE_ID,
        name: 'Front desk',
        tone: 'sage',
        isSystem: true,
        isLocked: false,
        preset: 'front_desk',
      },
      {
        id: ACCOUNTANT_ROLE_ID,
        name: 'Accountant',
        tone: 'lav',
        isSystem: true,
        isLocked: false,
        preset: 'accountant',
      },
    ];
    world.team = [
      { ...ACCOUNTANT, branchIds: every },
      { ...DESK, branchIds: every },
      { ...DOCTOR_NISHA, branchIds: every },
      { ...NITIN, branchIds: [branchIdOf('Vesu')] },
      OWNER,
    ];
  }

  /** The branch's default doctor, as `GET /app/branches/my` sends it. */
  function defaultDoctor(branchName: string, doctorId: string) {
    world.branches = world.branches.map((branch) =>
      branch.name === branchName ? { ...branch, defaultDoctorId: doctorId } : branch,
    );
  }

  /** The header's branch pick, saved in the member's preferences. */
  async function pickHeaderBranches(names: readonly string[]) {
    const { saveMyPreferences } = await import('@/shared/api/app/preferences-api.ts');
    await saveMyPreferences({ branchFilter: names.map(branchIdOf) });
  }

  /** The doctor the grid asks for — the one the form holds. */
  const askedDoctor = () => vi.mocked(fetchAppointmentSlots).mock.lastCall?.[0].doctorId;
  const askedBranch = () => vi.mocked(fetchAppointmentSlots).mock.lastCall?.[0].branchId;

  /** The Doctor field's options, by id. */
  async function doctorOptions(panel: HTMLElement) {
    const user = setUser();
    await user.click(within(panel).getByTestId(IDS.doctor));
    const listbox = await screen.findByRole('listbox');
    const ids = within(listbox)
      .getAllByRole('option')
      .map((option) =>
        option.getAttribute('data-testid')?.replace(`${IDS.doctor}-option-`, ''),
      );
    await user.keyboard('{Escape}');
    return ids;
  }

  it('starts with the branch’s default doctor (bug 199)', async () => {
    clinic();
    defaultDoctor('Adajan', NITIN.id);
    defaultDoctor('Adajan', DOCTOR_NISHA.id);
    renderNew({ prefill: { date: '2026-10-05' } });
    await form(NEW);
    await waitFor(() => expect(askedDoctor()).toBe(DOCTOR_NISHA.id));
  });

  it('never starts with the accountant or the front desk, even as the default (bug 199)', async () => {
    clinic();
    defaultDoctor('Adajan', DESK.id);
    renderNew({ prefill: { date: '2026-10-05' } });
    await form(NEW);
    await waitFor(() => expect(askedDoctor()).toBe(DOCTOR_NISHA.id));
  });

  it('skips a default doctor who left, then starts with the signed-in doctor (bug 199)', async () => {
    clinic();
    defaultDoctor('Adajan', 'mem_gone00000000000000000');
    world.me = OWNER.id;
    renderNew({ prefill: { date: '2026-10-05' } });
    await form(NEW);
    await waitFor(() => expect(askedDoctor()).toBe(OWNER.id));
  });

  it('starts with nobody when nobody can be the doctor', async () => {
    clinic();
    world.team = world.team.filter((member) => member.id === ACCOUNTANT.id);
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    expect(within(panel).getByTestId(IDS.doctor)).toHaveTextContent('Pick a doctor');
  });

  it('keeps the doctor clicked on the Day calendar over the default (bug 199)', async () => {
    clinic();
    defaultDoctor('Adajan', DOCTOR_NISHA.id);
    renderNew({ prefill: { date: '2026-10-05', time: '10:00', doctorId: OWNER.id } });
    await form(NEW);
    await waitFor(() => expect(askedDoctor()).toBe(OWNER.id));
  });

  it('shows the branch on a New visit, the header’s first pick, and uses its default doctor (bugs 199, 201)', async () => {
    clinic();
    defaultDoctor('Vesu', NITIN.id);
    await pickHeaderBranches(['Vesu', 'Varachha']);
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    // Varachha comes before Vesu in the branch order.
    expect(within(panel).getByTestId(IDS.branch)).toHaveTextContent('Varachha');
    await waitFor(() => expect(askedBranch()).toBe(branchIdOf('Varachha')));
    await pickHeaderBranches(['Vesu']);
    cleanup();
    renderNew({ prefill: { date: '2026-10-05' } });
    const single = await form(NEW);
    expect(within(single).getByTestId(IDS.branch)).toHaveTextContent('Vesu');
    await waitFor(() => expect(askedDoctor()).toBe(NITIN.id));
  });

  it('books at the branch picked in the form, and says it (bug 201)', async () => {
    const user = setUser();
    clinic();
    world.contacts = [structuredClone(RIYA)];
    renderNew({ prefill: { date: '2026-10-05', whoId: RIYA.id } });
    const panel = await form(NEW);
    await user.click(within(panel).getByTestId(IDS.branch));
    await user.click(
      await screen.findByTestId(`${IDS.branch}-option-${branchIdOf('Vesu')}`),
    );
    await waitFor(() => expect(askedBranch()).toBe(branchIdOf('Vesu')));
    await user.click(await slotAt(panel, '10:30'));
    await user.click(within(panel).getByTestId(`${NEW}-save`));
    await waitFor(() => expect(createAppointment).toHaveBeenCalledOnce());
    expect(vi.mocked(createAppointment).mock.calls[0]?.[0].input.branchId).toBe(
      branchIdOf('Vesu'),
    );
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith(
        expect.stringMatching(/^Booked #2870 at Vesu · /),
      ),
    );
  });

  it('shows no branch with one open branch', async () => {
    world.branches = world.branches.slice(0, 1);
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    expect(within(panel).queryByTestId(IDS.branch)).toBeNull();
  });

  it('offers only the doctors who work at the branch, and the owner (bug 202)', async () => {
    clinic();
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    const atMain = await doctorOptions(panel);
    expect(atMain).toContain(DOCTOR_NISHA.id);
    expect(atMain).toContain(OWNER.id);
    expect(atMain).not.toContain(NITIN.id);
    const user = setUser();
    await user.click(within(panel).getByTestId(IDS.branch));
    await user.click(
      await screen.findByTestId(`${IDS.branch}-option-${branchIdOf('Vesu')}`),
    );
    expect(await doctorOptions(panel)).toContain(NITIN.id);
  });

  it('offers an admin who is no doctor at every branch, and never starts a visit on them (bug 202)', async () => {
    clinic();
    const ADMIN_ROLE_ID = 'rol_admin000000000000000';
    const ADMIN = teamDoctor({
      id: 'mem_abha00000000000000000',
      name: 'Abha Admin',
      initials: 'AB',
      roleIds: [ADMIN_ROLE_ID],
      branchIds: [],
    });
    world.roles = [
      ...world.roles,
      {
        id: ADMIN_ROLE_ID,
        name: 'Admin',
        tone: 'plum',
        isSystem: true,
        isLocked: true,
        preset: 'admin',
      },
    ];
    // First of the team by name, the branch's default and the signed-in member — still no doctor.
    world.team = [ADMIN, ...world.team];
    defaultDoctor('Adajan', ADMIN.id);
    defaultDoctor('Vesu', ADMIN.id);
    world.me = ADMIN.id;
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    await waitFor(() => expect(askedDoctor()).toBe(DOCTOR_NISHA.id));
    expect(await doctorOptions(panel)).toContain(ADMIN.id);
    const user = setUser();
    await user.click(within(panel).getByTestId(IDS.branch));
    await user.click(
      await screen.findByTestId(`${IDS.branch}-option-${branchIdOf('Vesu')}`),
    );
    await waitFor(() => expect(askedBranch()).toBe(branchIdOf('Vesu')));
    expect(askedDoctor()).not.toBe(ADMIN.id);
    expect(await doctorOptions(panel)).toContain(ADMIN.id);
  });

  it('offers who works at the branch when the roles cannot be read, and starts on its default doctor only (review item 3)', async () => {
    clinic();
    vi.mocked(fetchRoleDirectory).mockRejectedValue(new Error('offline'));
    defaultDoctor('Vesu', NITIN.id);
    world.me = DESK.id;
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    // Adajan has no default doctor: nobody is preselected, yet the list is never empty.
    expect(within(panel).getByTestId(IDS.doctor)).toHaveTextContent('Pick a doctor');
    const atAdajan = await doctorOptions(panel);
    expect(atAdajan).toEqual(
      expect.arrayContaining([ACCOUNTANT.id, DESK.id, DOCTOR_NISHA.id]),
    );
    expect(atAdajan).not.toContain(NITIN.id);
    const user = setUser();
    await user.click(within(panel).getByTestId(IDS.branch));
    await user.click(
      await screen.findByTestId(`${IDS.branch}-option-${branchIdOf('Vesu')}`),
    );
    await waitFor(() => expect(askedDoctor()).toBe(NITIN.id));
  });

  it('offers a member of the clinic’s own role where they work, never preselected (review item 4)', async () => {
    clinic();
    const SENIOR_ROLE_ID = 'rol_senior00000000000000';
    const SENIOR = teamDoctor({
      id: 'mem_sana00000000000000000',
      name: 'Aaa Senior',
      initials: 'AS',
      roleIds: [SENIOR_ROLE_ID],
      branchIds: [branchIdOf('Adajan')],
    });
    world.roles = [
      ...world.roles,
      {
        id: SENIOR_ROLE_ID,
        name: 'Senior desk',
        tone: 'lime',
        isSystem: false,
        isLocked: false,
        preset: null,
      },
    ];
    world.team = [SENIOR, ...world.team];
    defaultDoctor('Adajan', SENIOR.id);
    world.me = SENIOR.id;
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    await waitFor(() => expect(askedDoctor()).toBe(DOCTOR_NISHA.id));
    const options = await doctorOptions(panel);
    expect(options).toContain(SENIOR.id);
    expect(options).not.toContain(DESK.id);
    expect(options).not.toContain(ACCOUNTANT.id);
  });

  it('picks the new branch’s doctor for an untouched field, clears a hand-picked one who does not work there (bugs 199, 202)', async () => {
    const user = setUser();
    clinic();
    defaultDoctor('Vesu', NITIN.id);
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    await waitFor(() => expect(askedDoctor()).toBe(DOCTOR_NISHA.id));
    await user.click(within(panel).getByTestId(IDS.branch));
    await user.click(
      await screen.findByTestId(`${IDS.branch}-option-${branchIdOf('Vesu')}`),
    );
    await waitFor(() => expect(askedDoctor()).toBe(NITIN.id));
    // Picked by hand, then a branch where Nitin does not work.
    await user.click(within(panel).getByTestId(IDS.doctor));
    await user.click(await screen.findByTestId(`${IDS.doctor}-option-${NITIN.id}`));
    await user.click(within(panel).getByTestId(IDS.branch));
    await user.click(
      await screen.findByTestId(`${IDS.branch}-option-${branchIdOf('Varachha')}`),
    );
    expect(within(panel).getByTestId(IDS.doctor)).toHaveTextContent('Pick a doctor');
    expect(notifyMock.info).toHaveBeenCalledWith(
      'Nitin Rao does not work at Varachha · pick another doctor',
      expect.anything(),
    );
  });

  it('keeps an old visit’s doctor who no longer works at its branch, marked (bug 202)', async () => {
    clinic();
    const user = setUser();
    const booking = appointmentRow({
      branchId: branchIdOf('Adajan'),
      doctorId: NITIN.id,
      doctor: NITIN,
    });
    const { onSaved } = renderBooking(booking);
    const panel = await form(EDIT);
    expect(within(panel).getByTestId(IDS.doctor)).toHaveTextContent(
      'Nitin Rao (not at this branch)',
    );
    await user.clear(within(panel).getByTestId(IDS.reason));
    await user.type(within(panel).getByTestId(IDS.reason), 'Review');
    await user.click(within(panel).getByTestId(`${EDIT}-save`));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(vi.mocked(updateAppointment).mock.calls[0]?.[0].fields).not.toHaveProperty(
      'doctorId',
    );
  });

  it('starts a Copy with its visit’s own doctor, never the branch’s default (bug 199)', async () => {
    const user = setUser();
    clinic();
    defaultDoctor('Vesu', DOCTOR_NISHA.id);
    const source = appointmentRow({
      branchId: branchIdOf('Vesu'),
      doctorId: NITIN.id,
      doctor: NITIN,
    });
    world.appointments = [source];
    const { onSaved } = renderNew({ prefill: { copyOf: source.id } });
    const panel = await form(NEW);
    await user.click(await slotAt(panel, '14:00'));
    // The grid asks for the doctor the form holds.
    expect(askedDoctor()).toBe(NITIN.id);
    expect(askedBranch()).toBe(branchIdOf('Vesu'));
    await user.click(within(panel).getByTestId(`${NEW}-save`));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    // Copied as is: the server books the source's doctor.
    expect(copyAppointment).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ appointmentId: source.id, startTime: '14:00' }),
    );
    expect(createAppointment).not.toHaveBeenCalled();
  });

  it('keeps a moved visit’s doctor when its time changes, never the branch’s default (bug 199)', async () => {
    const user = setUser();
    clinic();
    defaultDoctor('Vesu', DOCTOR_NISHA.id);
    const booking = appointmentRow({
      branchId: branchIdOf('Vesu'),
      doctorId: NITIN.id,
      doctor: NITIN,
    });
    world.slots.set(
      APPOINTMENT_TOMORROW,
      slotDay(APPOINTMENT_TOMORROW, ['10:00', '11:00', '11:30']),
    );
    const { onSaved } = renderBooking(booking);
    const panel = await form(EDIT);
    expect(within(panel).getByTestId(IDS.doctor)).toHaveTextContent('Nitin Rao');
    await user.click(await slotAt(panel, '11:00'));
    expect(askedDoctor()).toBe(NITIN.id);
    await user.click(within(panel).getByTestId(`${EDIT}-save`));
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(updateAppointment).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        appointmentId: booking.id,
        fields: { startTime: '11:00' },
      }),
    );
  });

  it('says a visit’s branch off the open list can’t be booked, the same while slots load, on a past day or closed (review)', async () => {
    const away = { ...BOOKING, branchId: 'brn_elsewhere0000000000' };
    const label = 'Can’t book here';
    // Slots still on their way: the same words, no flicker.
    vi.mocked(fetchAppointmentSlots).mockImplementationOnce(() => new Promise(() => {}));
    const loading = renderBooking(away);
    const first = await form(EDIT);
    expect(within(first).getByTestId(IDS.branch)).toHaveTextContent(label);
    loading.unmount();
    for (const closedReason of ['past', 'branch_inactive'] as const) {
      world.slots.set(
        BOOKING.date,
        slotDay(BOOKING.date, [], { closedReason, closedLabel: null }),
      );
      const view = renderBooking(away);
      const panel = await form(EDIT);
      await waitFor(() => expect(fetchAppointmentSlots).toHaveBeenCalled());
      expect(within(panel).getByTestId(IDS.branch)).toHaveTextContent(label);
      expect(within(panel).getByTestId(IDS.branch)).not.toHaveTextContent(/closed|your/i);
      view.unmount();
    }
  });

  it('says plainly when the doctor does not work at the branch', async () => {
    clinic();
    world.slots.set(
      '2026-10-05',
      slotDay('2026-10-05', [], {
        closedReason: 'doctor_not_at_branch',
        closedLabel: null,
      }),
    );
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    openSlotStep(panel);
    expect(
      await within(panel).findByText(
        'This doctor does not work at this branch · pick another doctor',
      ),
    ).toBeVisible();
  });

  it('never shows an old branch’s times after the branch changed (slow answer)', async () => {
    const user = setUser();
    clinic();
    let answerOld: (day: AppointmentSlotDay) => void = vi.fn();
    vi.mocked(fetchAppointmentSlots).mockImplementation((params) =>
      params.branchId === branchIdOf('Adajan')
        ? new Promise((resolve) => {
            answerOld = resolve;
          })
        : Promise.resolve(slotDay(params.date, ['16:00'])),
    );
    renderNew({ prefill: { date: '2026-10-05' } });
    const panel = await form(NEW);
    await waitFor(() => expect(askedBranch()).toBe(branchIdOf('Adajan')));
    await user.click(within(panel).getByTestId(IDS.branch));
    await user.click(
      await screen.findByTestId(`${IDS.branch}-option-${branchIdOf('Vesu')}`),
    );
    await slotAt(panel, '16:00');
    await act(async () => answerOld(slotDay('2026-10-05', ['09:00'])));
    expect(
      within(panel)
        .getAllByTestId(IDS.slotTime)
        .map((slot) => slot.getAttribute('data-time')),
    ).toEqual(['16:00']);
  });

  it('books once on a double click', async () => {
    const user = setUser();
    clinic();
    renderNew({ prefill: { date: '2026-10-05', whoId: RIYA.id } });
    const panel = await form(NEW);
    await user.click(await slotAt(panel, '10:30'));
    await user.dblClick(within(panel).getByTestId(`${NEW}-save`));
    await waitFor(() => expect(createAppointment).toHaveBeenCalledOnce());
  });

  describe('treatments sold at the branch (bug 198)', () => {
    const PICO = offeringRecord({
      id: 'off_pico',
      name: 'Pico laser toning',
      category: 'treatment',
      branchIds: [],
    });
    const EVERYWHERE = offeringRecord({
      id: 'off_peel',
      name: 'Glow peel',
      category: 'treatment',
      branchIds: [],
    });

    async function treatmentOptions(panel: HTMLElement) {
      const user = setUser();
      await user.click(within(panel).getByTestId(IDS.treatment));
      const listbox = await screen.findByRole('listbox');
      const names = within(listbox)
        .getAllByRole('option')
        .map((option) => option.textContent ?? '');
      await user.keyboard('{Escape}');
      return names;
    }

    it('lists a treatment only where it is sold, and clears it when the branch changes', async () => {
      const user = setUser();
      clinic();
      vi.mocked(fetchAllOfferings).mockResolvedValue([
        { ...PICO, branchIds: [branchIdOf('Vesu')] },
        EVERYWHERE,
      ]);
      await pickHeaderBranches(['Vesu']);
      renderNew({ prefill: { date: '2026-10-05', type: 'treatment' } });
      const panel = await form(NEW);
      expect((await treatmentOptions(panel)).join('|')).toContain('Pico laser toning');
      await user.click(within(panel).getByTestId(IDS.treatment));
      await user.click(await screen.findByTestId(`${IDS.treatment}-option-off_pico`));
      await user.click(within(panel).getByTestId(IDS.branch));
      await user.click(
        await screen.findByTestId(`${IDS.branch}-option-${branchIdOf('Adajan')}`),
      );
      expect(within(panel).getByTestId(IDS.treatment)).toHaveTextContent(
        'Pick a treatment',
      );
      expect(notifyMock.info).toHaveBeenCalledWith(
        'Pico laser toning is not sold at Adajan · pick another treatment',
        expect.anything(),
      );
      const atMain = (await treatmentOptions(panel)).join('|');
      expect(atMain).not.toContain('Pico laser toning');
      expect(atMain).toContain('Glow peel');
    });

    it('keeps an old visit’s treatment that is not sold at its branch', async () => {
      clinic();
      vi.mocked(fetchAllOfferings).mockResolvedValue([
        { ...PICO, branchIds: [branchIdOf('Vesu')] },
      ]);
      const booking = appointmentRow({
        branchId: branchIdOf('Adajan'),
        type: 'treatment',
        serviceLabel: 'Pico laser toning',
        offeringId: 'off_pico',
        durationMin: 30,
      });
      renderBooking(booking);
      const panel = await form(EDIT);
      expect(within(panel).getByTestId(IDS.treatment)).toHaveTextContent(
        'Pico laser toning',
      );
    });
  });
});

describe('AppointmentForm — review of form part one', () => {
  afterEach(() => {
    setAppTimeZone('Asia/Kolkata');
  });

  it('rechecks a kept time when the clinic’s zone moves today past it', async () => {
    // 23:00 on the 3rd in India; 07:30 on the 4th in a clinic 14 hours ahead of UTC.
    vi.setSystemTime(new Date('2026-10-03T17:30:00Z'));
    renderNew({ prefill: { date: '2026-10-04', time: '07:00' } });
    const panel = await form(NEW);
    expect(within(panel).getByTestId(`${NEW}-save`)).not.toHaveTextContent(
      /^Pick a time/,
    );
    act(() => {
      setAppTimeZone('Pacific/Kiritimati');
    });
    await waitFor(() =>
      expect(within(panel).getByTestId(`${NEW}-save`)).toHaveTextContent(/^Pick a time/),
    );
    expect(notifyMock.info).toHaveBeenCalledWith(
      expect.stringMatching(/^7:00\s?(AM|am) has passed/),
      expect.anything(),
    );
  });

  it('says so when the clinic switches off the treatment just picked', async () => {
    const user = setUser();
    const peel = offeringRecord({
      id: 'off_peel',
      name: 'Glow peel',
      category: 'treatment',
      branchIds: [],
    });
    vi.mocked(fetchAllOfferings).mockResolvedValue([peel]);
    const { queryClient } = renderNew({
      prefill: { date: '2026-10-05', type: 'treatment' },
    });
    const panel = await form(NEW);
    await user.click(within(panel).getByTestId(IDS.treatment));
    await user.click(await screen.findByTestId(`${IDS.treatment}-option-off_peel`));
    vi.mocked(fetchAllOfferings).mockResolvedValue([{ ...peel, isActive: false }]);
    await act(() => queryClient.invalidateQueries());
    await waitFor(() =>
      expect(within(panel).getByTestId(IDS.treatment)).toHaveTextContent(
        'Pick a treatment',
      ),
    );
    expect(notifyMock.info).toHaveBeenCalledWith(
      'Glow peel is no longer sold · pick another treatment',
      expect.anything(),
    );
  });
});
