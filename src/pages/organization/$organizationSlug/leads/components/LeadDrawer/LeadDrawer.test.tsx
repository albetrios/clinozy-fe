import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type * as AppointmentsApiModule from '@/shared/api/app/appointments-api.ts';
import type { AppointmentRow } from '@/shared/api/app/appointments-contracts.ts';
import type * as ContactActivitiesApiModule from '@/shared/api/app/contact-activities-api.ts';
import { fetchContactThread } from '@/shared/api/app/contact-activities-api.ts';
import type * as ContactsApiModule from '@/shared/api/app/contacts-api.ts';
import {
  contactQueryKeys,
  fetchContact,
  updateContact,
} from '@/shared/api/app/contacts-api.ts';
import type { Contact } from '@/shared/api/app/contacts-contracts.ts';
import type * as DirectoryApiModule from '@/shared/api/app/directory-api.ts';
import type * as LeadsApiModule from '@/shared/api/app/leads-api.ts';
import {
  countOpenLeadTasks,
  deleteLead,
  restoreLead,
  updateLead,
} from '@/shared/api/app/leads-api.ts';
import { FRONTEND_ERROR_CODES } from '@/shared/errors/frontend-error-codes.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import type { ViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import type * as NotifyModule from '@/shared/notify/index.ts';
import {
  LEAD_CHAT_WIDTH,
  useDevicePrefsStore,
} from '@/shared/store/useDevicePrefsStore/index.ts';
import { useLocaleStore } from '@/shared/store/useLocaleStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import type * as MyMembershipModule from '@/shared/tenancy/my-membership.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { appointmentRow } from '@/tests/utils/appointment-doubles.ts';

import {
  contactRecord,
  type ContactsWorld,
  daysAgo,
  leadRecord,
  type LeadsWorld,
  NOW,
  seededLeadsWorld,
} from '../../__tests__/integration/leads-test-data.ts';
import { renderLeadsRoutes } from '../../__tests__/integration/leads-test-router.tsx';
import { LeadsPage } from '../../LeadsPage.tsx';

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: {
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
    undo: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock('@/shared/notify/index.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof NotifyModule>()),
  notify: notifyMock,
}));
const viewport = vi.hoisted(() => ({
  tier: 'desktop' as ViewportTier,
  changed: new Set<() => void>(),
}));
vi.mock('@/shared/hooks/useViewportTier/index.ts', async () => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (listener: () => void) => {
    viewport.changed.add(listener);
    return () => viewport.changed.delete(listener);
  };
  return { useViewportTier: () => useSyncExternalStore(subscribe, () => viewport.tier) };
});
/** Turns the device, or drags the window across the phone width. */
function resizeTo(tier: ViewportTier) {
  act(() => {
    viewport.tier = tier;
    for (const listener of viewport.changed) listener();
  });
}
/**
 * Whether the member may book (`appointment:create`) and read tasks (`task:read`) — every other
 * ability is granted.
 */
const access = vi.hoisted(() => ({
  book: true,
  tasks: true,
  read: true,
  write: true,
  contact: true,
}));
vi.mock('@/shared/hooks/useAppAccess/index.ts', () => ({
  useAppAccess: () => ({
    previewRole: null,
    can: (section: string) =>
      (section !== 'appointments' || access.book) &&
      (section !== 'tasks' || access.tasks),
    canCode: (code: string) =>
      (code !== 'contact_activity:create' || access.write) &&
      (code !== 'contact_activity:read' || access.read) &&
      (code !== 'contact:read' || access.contact),
    viewableSections: [],
    isResolved: true,
  }),
}));

const world = vi.hoisted(() => ({}) as LeadsWorld);
const people = vi.hoisted(() => ({}) as ContactsWorld);
vi.mock('@/shared/api/app/leads-api.ts', async (importOriginal) => {
  const { leadsApiDouble } =
    await import('../../__tests__/integration/leads-test-data.ts');
  return { ...(await importOriginal<typeof LeadsApiModule>()), ...leadsApiDouble(world) };
});
vi.mock('@/shared/api/app/contacts-api.ts', async (importOriginal) => {
  const { contactsApiDouble } =
    await import('../../__tests__/integration/leads-test-data.ts');
  return {
    ...(await importOriginal<typeof ContactsApiModule>()),
    ...contactsApiDouble(people),
  };
});
vi.mock('@/shared/api/app/contact-activities-api.ts', async (importOriginal) => {
  const { contactActivitiesApiDouble } =
    await import('../../__tests__/integration/leads-test-data.ts');
  return {
    ...(await importOriginal<typeof ContactActivitiesApiModule>()),
    ...contactActivitiesApiDouble(),
  };
});
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => {
  const { directoryApiDouble } =
    await import('../../__tests__/integration/leads-test-data.ts');
  return {
    ...(await importOriginal<typeof DirectoryApiModule>()),
    ...directoryApiDouble(),
  };
});
/** The person's bookings, as `GET /app/appointments?contact_id=` answers them — none by default. */
const bookings = vi.hoisted(() => ({ rows: [] as AppointmentRow[] }));
// The stacked appointment form's reads: the day's free starts, no treatments; the person's bookings.
vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => {
  const { slotDay } = await import('@/tests/utils/appointment-doubles.ts');
  return {
    ...(await importOriginal<typeof AppointmentsApiModule>()),
    fetchAppointmentSlots: vi.fn(async ({ date }: { date: string }) =>
      slotDay(date, ['10:00', '10:30']),
    ),
    fetchPersonAppointments: vi.fn(async () => bookings.rows),
  };
});
// The one offerings catalogue — the booking step's "From offerings": empty here.
vi.mock('@/shared/api/app/offerings-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllOfferings: vi.fn(async () => []),
}));
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof MyMembershipModule>()),
  findMyMembershipId: vi.fn(async () => world.viewerId),
}));

const ANAYA = leadRecord();
const LEADS = '/organization/acme/leads';

const initialHourCycle = useLocaleStore.getState().hourCycle;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  viewport.tier = 'desktop';
  useLocaleStore.setState({ hourCycle: 'h12' });
  for (const mock of Object.values(notifyMock)) mock.mockReset();
  useDevicePrefsStore.setState({ leadChatWidth: LEAD_CHAT_WIDTH.initial });
  Object.assign(world, seededLeadsWorld());
  Object.assign(people, { contacts: [contactRecord()] });
  vi.resetAllMocks();
  access.book = true;
  bookings.rows = [];
  access.tasks = true;
  access.read = true;
  access.write = true;
  access.contact = true;
  signInTestMember();
});
afterEach(() => {
  vi.useRealTimers();
  useLocaleStore.setState({ hourCycle: initialHourCycle });
  useOrganizationStore.getState().clearOrganization();
});

async function openAnaya() {
  const view = renderLeadsRoutes(`${LEADS}/${ANAYA.id}?view=all`, LeadsPage);
  const drawer = await screen.findByTestId('lead-drawer');
  await within(drawer).findByRole('heading', { name: 'Edit lead' });
  return { ...view, drawer };
}

/** Presses "Edit contact" on the strip's contact card. */
async function pressEditContact(
  user: ReturnType<typeof userEvent.setup>,
  drawer: HTMLElement,
) {
  // The strip's own trigger — the chat header carries a contact card too.
  const trigger = within(drawer)
    .getAllByRole('button', { name: /Desai/ })
    .find((button) => !button.closest('[data-testid="lead-drawer-chat"]'));
  if (!trigger) throw new Error('no contact strip');
  await user.hover(trigger);
  await user.click(await screen.findByTestId('contact-card-edit'));
}

/** The lead drawer with the contact editor open over it. */
async function openContactEditor() {
  const user = userEvent.setup();
  const { drawer, queryClient } = await openAnaya();
  await pressEditContact(user, drawer);
  const editor = await screen.findByTestId('contact-editor');
  return { user, drawer, queryClient, editor };
}

/** An Info cell's text, its label first. */
const infoCell = (drawer: HTMLElement, label: string) =>
  within(within(drawer).getByRole('region', { name: 'Info' }))
    .getByText(label)
    .closest('div');

describe('LeadDrawer (KICKOFF §6.3)', () => {
  it('opens the details and the chat side by side, the title focused', async () => {
    const { drawer } = await openAnaya();
    expect(within(drawer).getByRole('heading', { name: 'Edit lead' })).toHaveFocus();
    expect(
      within(drawer).getByRole('button', { name: 'Copy lead ID #2363' }),
    ).toBeInTheDocument();
    for (const name of ['Lead details', 'Progress', 'Info']) {
      expect(within(drawer).getByRole('region', { name })).toBeInTheDocument();
    }
    expect(within(drawer).getByTestId('lead-drawer-chat')).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Save lead' })).toBeDisabled();
    // The person comes from their contact; the chat from their stream.
    expect(fetchContact).toHaveBeenCalledWith(ANAYA.contactId);
    await waitFor(() => expect(fetchContactThread).toHaveBeenCalledWith(ANAYA.contactId));
  });

  it('opens the chat on the lead’s divider: when it was created, and its source', async () => {
    const { drawer } = await openAnaya();
    const chat = within(drawer).getByTestId('lead-drawer-chat');
    expect(
      await within(chat).findByText(
        /^Lead created · Wed \W?10:00\sAM\W? · via WhatsApp$/i,
      ),
    ).toBeInTheDocument();
  });

  it('reads Info: created, the person’s last activity, the patient file and open tasks', async () => {
    const { drawer } = await openAnaya();
    expect(infoCell(drawer, 'Created')).toHaveTextContent(
      /^CreatedWed \W?10:00\sAM\W?$/i,
    );
    expect(infoCell(drawer, 'Last activity')).toHaveTextContent(
      /^Last activityYesterday \W?10:00\sAM\W?$/i,
    );
    expect(infoCell(drawer, 'Patient')).toHaveTextContent(/^PatientNot yet$/);
    await waitFor(() =>
      expect(infoCell(drawer, 'Open tasks')).toHaveTextContent(/^Open tasks1$/),
    );
    expect(countOpenLeadTasks).toHaveBeenCalledWith(ANAYA.id);
  });

  it('leaves Open tasks out for a member who reads no tasks (a role without task:read)', async () => {
    access.tasks = false;
    vi.mocked(countOpenLeadTasks).mockClear();
    const { drawer } = await openAnaya();
    expect(infoCell(drawer, 'Created')).toBeInTheDocument();
    expect(
      within(within(drawer).getByRole('region', { name: 'Info' })).queryByText(
        'Open tasks',
      ),
    ).not.toBeInTheDocument();
    expect(countOpenLeadTasks).not.toHaveBeenCalled();
  });

  it('reads "None yet" before any activity, and "Linked" once a check-in opened a file', async () => {
    world.leads = [
      leadRecord({ lastActivityAt: null, patientId: 'pat_anaya0000000000000000' }),
    ];
    const { drawer } = await openAnaya();
    expect(infoCell(drawer, 'Last activity')).toHaveTextContent(
      /^Last activityNone yet$/,
    );
    expect(infoCell(drawer, 'Patient')).toHaveTextContent(/^PatientLinked$/);
  });

  it('reads when a closed lead closed, and no close date while it is open (clinozy-be D10)', async () => {
    const open = await openAnaya();
    expect(
      within(within(open.drawer).getByRole('region', { name: 'Info' })).queryByText(
        'Closed',
      ),
    ).not.toBeInTheDocument();
    open.unmount();

    world.leads = [leadRecord({ status: 'lost', closedAt: daysAgo(1) })];
    const { drawer } = await openAnaya();
    expect(infoCell(drawer, 'Closed')).toHaveTextContent(
      /^ClosedYesterday \W?10:00\sAM\W?$/i,
    );
  });

  it('moves the lead at once from Progress: Contacted asks when to follow up, then saves with Undo (D25)', async () => {
    const user = userEvent.setup();
    const { drawer } = await openAnaya();
    const progress = within(drawer).getByRole('region', { name: 'Progress' });
    await user.click(within(progress).getByRole('button', { name: /Contacted/ }));
    const picker = await screen.findByTestId('lead-drawer-follow-up');
    await user.click(within(picker).getByTestId('lead-drawer-follow-up-pick-tomorrow'));
    await user.click(within(picker).getByTestId('lead-drawer-follow-up-set'));
    await waitFor(() => expect(updateLead).toHaveBeenCalledOnce());
    expect(updateLead).toHaveBeenCalledWith({
      leadId: ANAYA.id,
      fields: { status: 'contacted', followUpAt: expect.any(String) },
      expectedUpdatedAt: ANAYA.updatedAt,
      idempotencyKey: expect.any(String),
    });
    await waitFor(() =>
      expect(notifyMock.undo).toHaveBeenCalledWith(
        expect.stringMatching(/^Anaya Desai → Contacted · /),
        expect.objectContaining({ onUndo: expect.any(Function) }),
      ),
    );
    expect(world.leads[0]?.status).toBe('contacted');
    // Nothing waits for Save.
    expect(within(drawer).getByRole('button', { name: 'Save lead' })).toBeDisabled();
  });

  it('closes the lead from the Next step card at once — Not interested — with Undo (D25)', async () => {
    const user = userEvent.setup();
    const { drawer } = await openAnaya();
    const card = within(drawer).getByTestId('lead-drawer-next-step');
    expect(card).toHaveTextContent('Say hello to Anaya');
    await user.click(within(card).getByTestId('lead-drawer-outcome-not_interested'));
    await waitFor(() =>
      expect(updateLead).toHaveBeenCalledWith(
        expect.objectContaining({ fields: { status: 'not_interested' } }),
      ),
    );
    await waitFor(() =>
      expect(notifyMock.undo).toHaveBeenCalledWith(
        'Anaya Desai → Not interested',
        expect.anything(),
      ),
    );
  });

  it('discards the draft, and asks before closing over unsaved changes', async () => {
    const user = userEvent.setup();
    const { drawer, router } = await openAnaya();
    await user.click(within(drawer).getByRole('button', { name: 'Peel' }));
    await user.click(within(drawer).getByRole('button', { name: 'Discard' }));
    expect(within(drawer).getByRole('button', { name: 'Save lead' })).toBeDisabled();
    await user.click(within(drawer).getByRole('button', { name: 'Peel' }));
    await user.click(screen.getByTestId('lead-drawer-close'));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(LEADS));
    expect(router.state.location.search).toMatchObject({ view: 'all' });
    expect(updateLead).not.toHaveBeenCalled();
  });

  it('removes the lead with a reason — one the schema lacks stored as Other — and Undo restores it', async () => {
    const user = userEvent.setup();
    const { router } = await openAnaya();
    await user.click(screen.getByTestId('lead-drawer-remove'));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('radio', { name: 'Spam' }));
    await user.click(within(confirm).getByRole('button', { name: 'Remove lead' }));
    await waitFor(() =>
      expect(notifyMock.undo).toHaveBeenCalledWith(
        'Lead #2363 removed · Spam',
        expect.objectContaining({ onUndo: expect.any(Function) }),
      ),
    );
    expect(deleteLead).toHaveBeenCalledExactlyOnceWith({
      leadId: ANAYA.id,
      reason: 'other',
      note: 'Spam',
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(LEADS));
    expect(world.leads.map((lead) => lead.id)).not.toContain(ANAYA.id);

    const [, options] = notifyMock.undo.mock.lastCall ?? [];
    act(() => options.onUndo());
    await waitFor(() =>
      expect(restoreLead).toHaveBeenCalledWith(ANAYA.id, expect.any(String)),
    );
    await waitFor(() => expect(world.leads.map((lead) => lead.id)).toContain(ANAYA.id));
  });

  it('edits the person from the strip’s contact card, saving with the read’s `updated_at`', async () => {
    const { user, editor } = await openContactEditor();
    expect(within(editor).getByTestId('contact-editor-id')).toHaveTextContent('#2363');
    await user.clear(within(editor).getByTestId('contact-editor-first-name'));
    await user.click(within(editor).getByTestId('contact-editor-done'));
    // A contact needs its first name: the editor stays.
    expect(within(editor).getByTestId('contact-editor-first-name')).toBeInvalid();
    expect(within(editor).getByText('Add a name')).toBeInTheDocument();
    expect(updateContact).not.toHaveBeenCalled();

    await user.type(within(editor).getByTestId('contact-editor-first-name'), 'Anya');
    await user.click(within(editor).getByTestId('contact-editor-done'));
    await waitFor(() =>
      expect(notifyMock.success).toHaveBeenCalledWith(
        'Contact updated · applies everywhere',
      ),
    );
    expect(updateContact).toHaveBeenCalledExactlyOnceWith({
      contactId: ANAYA.contactId,
      fields: expect.objectContaining({
        firstName: 'Anya',
        lastName: 'Desai',
        phones: [{ phone: '+919879521034', isOnWhatsapp: true }],
      }),
      expectedUpdatedAt: contactRecord().updatedAt,
      idempotencyKey: expect.any(String),
    });
    expect(people.contacts[0]?.name).toBe('Anya Desai');
  });

  // The open chat reads the person again; the save must still say which read it started from, so
  // the server can refuse to lay it over a colleague's change (409 record_changed).
  it('saves an edit with the read it was opened on, though the person was read again since', async () => {
    const user = userEvent.setup();
    const { drawer } = await openAnaya();
    const trigger = within(drawer)
      .getAllByRole('button', { name: /Anaya Desai/ })
      .find((button) => !button.closest('[data-testid="lead-drawer-chat"]'));
    if (!trigger) throw new Error('no contact strip');
    await user.hover(trigger);
    await user.click(await screen.findByTestId('contact-card-edit'));
    const editor = await screen.findByTestId('contact-editor');

    const reads = vi.mocked(fetchContact).mock.calls.length;
    people.contacts = [
      {
        ...contactRecord(),
        email: 'new@example.com',
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
    ];
    act(() => void window.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() =>
      expect(vi.mocked(fetchContact).mock.calls.length).toBeGreaterThan(reads),
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    await user.type(within(editor).getByTestId('contact-editor-first-name'), 'a');
    await user.click(within(editor).getByTestId('contact-editor-done'));
    await waitFor(() => expect(updateContact).toHaveBeenCalledOnce());
    expect(vi.mocked(updateContact).mock.calls[0]?.[0].expectedUpdatedAt).toBe(
      contactRecord().updatedAt,
    );
  });

  it('never deletes a short main number: Done marks it, and the other stays second', async () => {
    const [main] = contactRecord().phones;
    const second = { phone: '+919099055120', isPrimary: false, isOnWhatsapp: true };
    Object.assign(people, { contacts: [contactRecord({ phones: [main!, second] })] });
    const { user, editor } = await openContactEditor();

    const mobile = within(editor).getByRole('textbox', { name: 'Mobile 1' });
    await user.type(mobile, '{Backspace}');
    await user.click(within(editor).getByTestId('contact-editor-done'));
    expect(mobile).toHaveAccessibleDescription('Mobile needs 10 digits');
    expect(updateContact).not.toHaveBeenCalled();

    await user.type(mobile, '5');
    await user.click(within(editor).getByTestId('contact-editor-done'));
    await waitFor(() => expect(updateContact).toHaveBeenCalledOnce());
    expect(people.contacts[0]?.phones).toEqual([
      expect.objectContaining({ phone: '+919879521035', isPrimary: true }),
      expect.objectContaining({ phone: '+919099055120', isPrimary: false }),
    ]);
  });

  it('never deletes a saved second number by its empty row: Done asks, × removes', async () => {
    const [main] = contactRecord().phones;
    const second = { phone: '+919099055120', isPrimary: false, isOnWhatsapp: true };
    Object.assign(people, { contacts: [contactRecord({ phones: [main!, second] })] });
    const { user, editor } = await openContactEditor();
    await user.click(within(editor).getByTestId('contact-editor-add-number'));
    const saved = within(editor).getByRole('textbox', { name: 'Mobile 2' });
    await user.clear(saved);
    await user.click(within(editor).getByTestId('contact-editor-done'));
    expect(saved).toHaveFocus();
    expect(saved).toHaveAccessibleDescription(
      'Type the 10-digit mobile, or press × to remove it',
    );
    // The row added here and never filled is no question.
    expect(within(editor).getByRole('textbox', { name: 'Mobile 3' })).toBeValid();
    expect(updateContact).not.toHaveBeenCalled();

    await user.click(within(editor).getByTestId('contact-editor-remove-number-2'));
    await user.click(within(editor).getByTestId('contact-editor-done'));
    await waitFor(() => expect(updateContact).toHaveBeenCalledOnce());
    expect(people.contacts[0]?.phones).toEqual([
      expect.objectContaining({ phone: '+919879521034' }),
    ]);
  });

  it('never deletes a saved Instagram handle by its empty row: Done asks, × removes', async () => {
    Object.assign(people, {
      contacts: [contactRecord({ instagramHandles: ['@anaya', '@anaya.skin'] })],
    });
    const { user, editor } = await openContactEditor();
    await user.click(within(editor).getByTestId('contact-editor-add-handle'));
    const saved = within(editor).getByRole('textbox', { name: 'Instagram 1' });
    await user.clear(saved);
    await user.click(within(editor).getByTestId('contact-editor-done'));
    expect(saved).toHaveFocus();
    expect(saved).toBeInvalid();
    expect(saved).toHaveAccessibleDescription('Type the handle, or press × to remove it');
    expect(within(editor).getByRole('textbox', { name: 'Instagram 3' })).toBeValid();
    expect(updateContact).not.toHaveBeenCalled();

    await user.click(
      within(editor).getAllByRole('button', { name: 'Remove handle' })[0]!,
    );
    await user.click(within(editor).getByTestId('contact-editor-done'));
    await waitFor(() => expect(updateContact).toHaveBeenCalledOnce());
    expect(people.contacts[0]?.instagramHandles).toEqual(['@anaya.skin']);
  });

  it('keeps a saved landline as it is when only the name changes', async () => {
    const [main] = contactRecord().phones;
    const landline = { phone: '+912812345678', isPrimary: false, isOnWhatsapp: false };
    Object.assign(people, { contacts: [contactRecord({ phones: [main!, landline] })] });
    const { user, editor } = await openContactEditor();

    await user.type(within(editor).getByTestId('contact-editor-last-name'), 'i');
    await user.click(within(editor).getByTestId('contact-editor-done'));
    await waitFor(() => expect(updateContact).toHaveBeenCalledOnce());
    expect(people.contacts[0]).toMatchObject({
      name: 'Anaya Desaii',
      phones: [{ phone: '+919879521034' }, landline],
    });
  });

  describe('Edit contact’s save (bug 14)', () => {
    const refusal = (status: number, error?: Record<string, unknown>) =>
      new HttpError(
        `HTTP ${status}`,
        status,
        '/app/contacts',
        'PATCH',
        error && { error },
      );
    const lost = () => refusal(0);
    const stale = () => refusal(409, { reason: 'record_changed', detail: 'by usr_x' });
    const sends = () => vi.mocked(updateContact).mock.calls.map(([sent]) => sent);
    const field = (editor: HTMLElement, name: string) =>
      within(editor).getByTestId(`contact-editor-${name}`);
    const closed = () =>
      waitFor(() => expect(screen.queryByTestId('contact-editor')).toBeNull());
    /** The last failure toast's button. */
    const toastAction = () => {
      const options = notifyMock.error.mock.lastCall?.[1] as
        { action?: { label: string; onClick: () => void } } | undefined;
      if (!options?.action) throw new Error('no toast action');
      return options.action;
    };
    /** A colleague saves the contact: the server holds it, this screen does not know. */
    const colleagueSaves = (patch: Partial<Contact>) => {
      people.contacts = [
        contactRecord({ updatedAt: '2026-10-05T08:00:00.000Z', ...patch }),
      ];
    };

    it('closes only once saved, and saves once however often Done is pressed', async () => {
      let answer = (_contact: Contact) => {};
      vi.mocked(updateContact).mockImplementationOnce(
        () => new Promise((resolve) => (answer = resolve)),
      );
      const { user, editor } = await openContactEditor();
      await user.type(field(editor, 'last-name'), 'i');
      const done = field(editor, 'done');
      act(() => {
        done.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        done.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await user.keyboard('{Control>}{Enter}{Enter}{/Control}{Escape}');
      expect(updateContact).toHaveBeenCalledOnce();
      expect(editor).toBeInTheDocument();
      expect(done).toBeDisabled();
      expect(notifyMock.success).not.toHaveBeenCalled();

      await act(async () => answer(contactRecord({ lastName: 'Desaii' })));
      await closed();
      expect(notifyMock.success).toHaveBeenCalledExactlyOnceWith(
        'Contact updated · applies everywhere',
      );
      expect(updateContact).toHaveBeenCalledOnce();
    });

    it('stays open on a number of someone else, in the server’s words, then saves the corrected one', async () => {
      const taken =
        '+919825011241 is already on Rhea Shah (C-10412) in another household';
      vi.mocked(updateContact).mockRejectedValueOnce(
        refusal(409, { reason: 'contact_phone_exists', detail: taken }),
      );
      const { user, editor } = await openContactEditor();
      await user.type(field(editor, 'last-name'), 'i');
      const mobile = field(editor, 'mobile-1');
      await user.clear(mobile);
      await user.type(mobile, '9825011241');
      await user.click(field(editor, 'done'));
      await waitFor(() => expect(notifyMock.error).toHaveBeenCalledWith(taken));
      expect(field(editor, 'last-name')).toHaveValue('Desaii');
      expect(mobile).toHaveValue('98250 11241');

      await user.type(mobile, '{Backspace}2');
      await user.click(field(editor, 'done'));
      await closed();
      expect(people.contacts[0]).toMatchObject({
        name: 'Anaya Desaii',
        primaryPhone: '+919825011242',
      });
    });

    it('says a field’s own refusal rather than the general one', async () => {
      vi.mocked(updateContact).mockRejectedValueOnce(
        new HttpError('HTTP 400', 400, '/app/contacts', 'PATCH', {
          error: {
            detail: 'Validation failed',
            errors: [{ field: 'phones', message: 'List each number once' }],
          },
        }),
      );
      const { user, editor } = await openContactEditor();
      await user.type(field(editor, 'last-name'), 'i');
      await user.click(field(editor, 'done'));
      await waitFor(() =>
        expect(notifyMock.error).toHaveBeenCalledWith('List each number once'),
      );
    });

    it('keeps the typing without internet: "Not saved", and Retry saves the form as it is now', async () => {
      vi.mocked(updateContact).mockRejectedValueOnce(
        refusal(0, { reason: FRONTEND_ERROR_CODES.REQUEST_NOT_SENT }),
      );
      const { user, editor } = await openContactEditor();
      await user.type(field(editor, 'last-name'), 'i');
      await user.click(field(editor, 'done'));
      expect(
        await within(editor).findByText('Not saved · your changes are kept'),
      ).toBeInTheDocument();
      await user.type(field(editor, 'last-name'), 'a');
      expect(toastAction().label).toBe('Retry');
      act(() => toastAction().onClick());
      await closed();
      expect(people.contacts[0]?.name).toBe('Anaya Desaiia');
    });

    it('is not sure after a lost answer, and tries again with the same key', async () => {
      vi.mocked(updateContact).mockRejectedValueOnce(lost());
      const { user, editor } = await openContactEditor();
      await user.type(field(editor, 'last-name'), 'i');
      await user.click(field(editor, 'done'));
      expect(
        await within(editor).findByText('Not sure it was saved'),
      ).toBeInTheDocument();
      await user.click(field(editor, 'done'));
      await closed();
      const [first, second] = sends();
      expect(second).toEqual(first);
    });

    it('holds the contact it opened on: a newer read meanwhile never passes for it', async () => {
      const { user, editor, queryClient } = await openContactEditor();
      await user.type(field(editor, 'last-name'), 'i');
      colleagueSaves({ firstName: 'Ananya' });
      await act(() => queryClient.invalidateQueries());
      await waitFor(() =>
        expect(vi.mocked(fetchContact).mock.calls.length).toBeGreaterThan(1),
      );
      expect(field(editor, 'first-name')).toHaveValue('Anaya');

      vi.mocked(updateContact).mockRejectedValueOnce(stale());
      await user.click(field(editor, 'done'));
      await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
      expect(sends()[0]?.expectedUpdatedAt).toBe(contactRecord().updatedAt);
    });

    it('brings a colleague’s changes in on Reload, and the next Done keeps both', async () => {
      const { user, editor } = await openContactEditor();
      await user.type(field(editor, 'last-name'), 'i');
      await user.click(field(editor, 'add-number'));
      await user.type(field(editor, 'mobile-2'), '9898012345');
      const theirs = { phone: '+919712300001', isPrimary: false, isOnWhatsapp: false };
      colleagueSaves({
        firstName: 'Ananya',
        phones: [...contactRecord().phones, theirs],
        preferenceTags: ['no_calls'],
      });
      vi.mocked(updateContact).mockRejectedValueOnce(stale());
      await user.click(field(editor, 'done'));
      await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
      expect(field(editor, 'last-name')).toHaveValue('Desaii');

      // Its own words: here the typing is not to be made again.
      expect(notifyMock.error.mock.lastCall?.[0]).toBe(
        'Someone else saved this contact meanwhile. Reload brings in their changes and keeps what you typed.',
      );
      expect(toastAction().label).toBe('Reload');
      act(() => toastAction().onClick());
      await waitFor(() => expect(field(editor, 'first-name')).toHaveValue('Ananya'));
      expect(field(editor, 'last-name')).toHaveValue('Desaii');
      expect(field(editor, 'mobile-2')).toHaveValue('98980 12345');
      expect(field(editor, 'mobile-3')).toHaveValue('97123 00001');
      // Not saved by itself: the joined form is there to read first.
      expect(updateContact).toHaveBeenCalledOnce();

      await user.click(field(editor, 'done'));
      await closed();
      expect(sends()[1]).toMatchObject({ expectedUpdatedAt: '2026-10-05T08:00:00.000Z' });
      expect(sends()[1]?.idempotencyKey).not.toBe(sends()[0]?.idempotencyKey);
      expect(people.contacts[0]).toMatchObject({
        name: 'Ananya Desaii',
        preferenceTags: ['no_calls'],
        phones: [
          { phone: '+919879521034' },
          { phone: '+919898012345' },
          { phone: '+919712300001' },
        ],
      });
    });

    it('shows the colleague’s value of a field both changed, and Done keeps mine', async () => {
      const { user, editor } = await openContactEditor();
      const first = field(editor, 'first-name');
      await user.clear(first);
      await user.type(first, 'Riya');
      colleagueSaves({ firstName: 'Meera', lastName: 'Shah' });
      vi.mocked(updateContact).mockRejectedValueOnce(stale());
      await user.click(field(editor, 'step-preferences-trigger'));
      await user.click(field(editor, 'done'));
      await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
      act(() => toastAction().onClick());

      expect(await within(editor).findByText(/Someone else saved/)).toHaveTextContent(
        'Meera',
      );
      expect(field(editor, 'first-name')).toHaveValue('Riya');
      expect(field(editor, 'last-name')).toHaveValue('Shah');
      await user.click(field(editor, 'done'));
      await closed();
      expect(people.contacts[0]?.name).toBe('Riya Shah');
    });

    it('blames nobody when an earlier try of its own failed, and still keeps the typing', async () => {
      vi.mocked(updateContact)
        .mockRejectedValueOnce(lost())
        .mockRejectedValueOnce(stale());
      const { user, editor } = await openContactEditor();
      await user.type(field(editor, 'last-name'), 'i');
      await user.click(field(editor, 'done'));
      await within(editor).findByText('Not sure it was saved');
      await user.click(field(editor, 'done'));
      await waitFor(() =>
        expect(notifyMock.error).toHaveBeenLastCalledWith(
          'This contact changed after you opened it, maybe by your own earlier save. Reload brings in the changes and keeps what you typed.',
          expect.anything(),
        ),
      );
    });

    it('never takes its own landed save for a colleague’s: the corrected number replaces it', async () => {
      const { user, editor } = await openContactEditor();
      const mobile = field(editor, 'mobile-1');
      await user.type(mobile, '{Backspace}5');
      vi.mocked(updateContact).mockRejectedValueOnce(lost());
      await user.click(field(editor, 'done'));
      await within(editor).findByText('Not sure it was saved');
      // It had landed; the desk corrects the number before trying again.
      colleagueSaves({
        primaryPhone: '+919879521035',
        phones: [{ phone: '+919879521035', isPrimary: true, isOnWhatsapp: true }],
        preferenceTags: ['mornings'],
      });
      await user.type(mobile, '{Backspace}6');
      vi.mocked(updateContact).mockRejectedValueOnce(
        refusal(422, { code: 'idempotency_key_reuse' }),
      );
      await user.click(field(editor, 'done'));
      expect(sends()[1]?.idempotencyKey).toBe(sends()[0]?.idempotencyKey);
      expect(await within(editor).findByText('Already saved')).toBeInTheDocument();
      expect(notifyMock.error).toHaveBeenLastCalledWith(
        'Your earlier save went through. What you typed since is still here, so press Done to save it.',
        expect.anything(),
      );
      // Read again and joined: the colleague's preference shows on the folded step.
      await within(editor).findByText('Mornings');
      expect(within(editor).queryByTestId('contact-editor-mobile-2')).toBeNull();
      expect(mobile).toHaveValue('98795 21036');

      await user.click(field(editor, 'done'));
      await closed();
      expect(sends()[2]?.idempotencyKey).not.toBe(sends()[0]?.idempotencyKey);
      expect(people.contacts[0]).toMatchObject({
        phones: [{ phone: '+919879521036' }],
        preferenceTags: ['mornings'],
      });
    });

    it('measures the typing from the lost save that landed, not from a later lost one', async () => {
      const { user, editor } = await openContactEditor();
      const mobile = field(editor, 'mobile-1');
      vi.mocked(updateContact)
        .mockRejectedValueOnce(lost())
        .mockRejectedValueOnce(lost())
        .mockRejectedValueOnce(refusal(422, { code: 'idempotency_key_reuse' }));
      for (const [at, last] of ['5', '6', '7'].entries()) {
        await user.type(mobile, `{Backspace}${last}`);
        await user.click(field(editor, 'done'));
        await waitFor(() => expect(sends()).toHaveLength(at + 1));
        // The first one landed, although no answer came for it.
        colleagueSaves({
          primaryPhone: '+919879521035',
          phones: [{ phone: '+919879521035', isPrimary: true, isOnWhatsapp: true }],
          preferenceTags: ['mornings'],
        });
      }
      // Read again and joined.
      await within(editor).findByText('Mornings');
      await user.click(field(editor, 'done'));
      await closed();
      expect(sends()[3]?.fields.phones).toEqual([
        { phone: '+919879521037', isOnWhatsapp: true },
      ]);
    });

    it('opens again on what was just saved, before the refetch lands', async () => {
      const { user, editor, drawer } = await openContactEditor();
      await user.type(field(editor, 'last-name'), 'i');
      vi.mocked(fetchContact).mockImplementation(() => new Promise(() => {}));
      await user.click(field(editor, 'done'));
      await closed();
      await pressEditContact(user, drawer);
      const again = await screen.findByTestId('contact-editor');
      expect(field(again, 'last-name')).toHaveValue('Desaii');
    });

    it('never opens on a copy known to be old: it waits for the read, loading', async () => {
      const { user, editor, drawer } = await openContactEditor();
      await user.type(field(editor, 'mobile-1'), '{Backspace}5');
      vi.mocked(updateContact).mockRejectedValueOnce(lost());
      await user.click(field(editor, 'done'));
      await within(editor).findByText('Not sure it was saved');
      let answer = () => {};
      vi.mocked(fetchContact).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            // The lost save had landed after all.
            answer = () =>
              resolve(
                contactRecord({
                  updatedAt: '2026-10-05T08:00:00.000Z',
                  phones: [
                    { phone: '+919879521035', isPrimary: true, isOnWhatsapp: true },
                  ],
                }),
              );
          }),
      );
      await user.click(field(editor, 'dismiss'));
      await user.click(await screen.findByTestId('confirm-accept'));
      await closed();

      await pressEditContact(user, drawer);
      expect(await screen.findByTestId('contact-editor-skeleton')).toBeInTheDocument();
      expect(screen.queryByTestId('contact-editor-mobile-1')).toBeNull();
      await act(async () => answer());
      expect(await screen.findByTestId('contact-editor-mobile-1')).toHaveValue(
        '98795 21035',
      );
    });

    it('says so when that read fails, and opens nothing', async () => {
      const { user, editor, drawer, queryClient } = await openContactEditor();
      await user.click(field(editor, 'dismiss'));
      await closed();
      await act(() =>
        queryClient.invalidateQueries({
          queryKey: contactQueryKeys.all,
          refetchType: 'none',
        }),
      );
      vi.mocked(fetchContact).mockRejectedValueOnce(
        new HttpError('HTTP 503', 503, '/app/contacts', 'GET'),
      );
      await pressEditContact(user, drawer);
      await waitFor(() => expect(notifyMock.error).toHaveBeenCalledOnce());
      await closed();
      // Asked again, it opens.
      await pressEditContact(user, drawer);
      expect(await screen.findByTestId('contact-editor-first-name')).toHaveValue('Anaya');
    });

    it('left for the list after a lost save, opens on a fresh read too', async () => {
      const user = userEvent.setup();
      const { drawer, router } = await openAnaya();
      await pressEditContact(user, drawer);
      const editor = await screen.findByTestId('contact-editor');
      await user.type(field(editor, 'mobile-1'), '{Backspace}5');
      vi.mocked(updateContact).mockRejectedValueOnce(lost());
      await user.click(field(editor, 'done'));
      await within(editor).findByText('Not sure it was saved');
      // The lost save had landed after all.
      colleagueSaves({
        phones: [{ phone: '+919879521035', isPrimary: true, isOnWhatsapp: true }],
      });
      void router.navigate({ to: LEADS });
      await user.click(await screen.findByTestId('confirm-accept'));
      await waitFor(() => expect(screen.queryByTestId('lead-drawer')).toBeNull());

      await act(() => router.navigate({ to: `${LEADS}/${ANAYA.id}` }));
      await pressEditContact(user, await screen.findByTestId('lead-drawer'));
      expect(await screen.findByTestId('contact-editor-mobile-1')).toHaveValue(
        '98795 21035',
      );
    });

    it('closes when another lead opens: no form of one person over the next', async () => {
      const other = world.leads.find((lead) => lead.contactId !== ANAYA.contactId);
      if (!other) throw new Error('no second lead');
      people.contacts.push(contactRecord({ id: other.contactId, firstName: 'Other' }));
      const user = userEvent.setup();
      const { router } = renderLeadsRoutes(`${LEADS}/${other.id}?view=all`, LeadsPage);
      await screen.findByTestId('lead-drawer');
      await act(() => router.navigate({ to: `${LEADS}/${ANAYA.id}` }));
      await waitFor(() => expect(fetchContact).toHaveBeenCalledWith(ANAYA.contactId));
      await pressEditContact(user, await screen.findByTestId('lead-drawer'));
      expect(await screen.findByTestId('contact-editor')).toBeInTheDocument();
      await act(() => router.navigate({ to: `${LEADS}/${other.id}` }));
      await closed();
      expect(screen.getByTestId('lead-drawer')).toBeInTheDocument();
    });

    it('left after a failed save, takes its toast away and opens on the newest contact', async () => {
      const { user, editor, drawer } = await openContactEditor();
      await user.type(field(editor, 'last-name'), 'i');
      colleagueSaves({ firstName: 'Ananya', name: 'Ananya Desai' });
      vi.mocked(updateContact).mockRejectedValueOnce(stale());
      await user.click(field(editor, 'done'));
      await waitFor(() => expect(notifyMock.error).toHaveBeenCalled());
      await user.click(field(editor, 'dismiss'));
      await user.click(await screen.findByTestId('confirm-accept'));
      await closed();
      expect(notifyMock.dismiss).toHaveBeenCalledWith('contact-save-failed');

      await pressEditContact(user, drawer);
      const again = await screen.findByTestId('contact-editor');
      expect(field(again, 'first-name')).toHaveValue('Ananya');
      expect(field(again, 'last-name')).toHaveValue('Desai');
    });
  });

  describe('turning the device with Edit contact open', () => {
    const part = (name: string) => screen.getByTestId(`contact-editor-${name}`);

    it('keeps the typing, the words in the box and the errors, both ways', async () => {
      const { user } = await openContactEditor();
      await user.type(part('last-name'), 'i');
      await user.click(part('step-preferences-trigger'));
      await user.click(part('custom'));
      await user.type(part('custom-input'), '10:30');
      await user.click(part('done'));
      for (const tier of ['phone', 'desktop', 'phone'] as const) {
        resizeTo(tier);
        expect(part('custom-input')).toHaveValue('10:30');
        expect(part('custom-input')).toBeInvalid();
        expect(part('step-identity-peek')).toHaveTextContent('Desaii');
      }
      await user.clear(part('custom-input'));
      await user.type(part('custom-input'), '10 30 only');
      await user.click(part('done'));
      await waitFor(() => expect(screen.queryByTestId('contact-editor')).toBeNull());
      expect(people.contacts[0]).toMatchObject({
        name: 'Anaya Desaii',
        preferenceTags: ['10_30_only'],
      });
    });

    it('keeps a save that runs, and one waiting for Retry', async () => {
      const { user } = await openContactEditor();
      await user.type(part('last-name'), 'i');
      let fail = (_error: unknown) => {};
      vi.mocked(updateContact).mockImplementationOnce(
        () => new Promise((_, reject) => (fail = reject)),
      );
      await user.click(part('done'));
      resizeTo('phone');
      expect(part('done')).toBeDisabled();
      await act(async () => fail(new HttpError('HTTP 0', 0, '/app/contacts', 'PATCH')));
      expect(await screen.findByText('Not sure it was saved')).toBeInTheDocument();

      resizeTo('desktop');
      expect(notifyMock.dismiss).not.toHaveBeenCalled();
      const options = notifyMock.error.mock.lastCall?.[1] as {
        action: { onClick: () => void };
      };
      act(() => options.action.onClick());
      await waitFor(() => expect(screen.queryByTestId('contact-editor')).toBeNull());
      const [first, second] = vi.mocked(updateContact).mock.calls.map(([sent]) => sent);
      expect(second).toEqual(first);
      expect(people.contacts[0]?.name).toBe('Anaya Desaii');
    });

    it('keeps New lead’s new contact too', async () => {
      const user = userEvent.setup();
      renderLeadsRoutes(`${LEADS}/create`, LeadsPage);
      await user.click(await screen.findByTestId('new-lead-new-contact'));
      await user.click(screen.getByTestId('new-lead-contact-quick-add-more'));
      await user.type(await screen.findByTestId('contact-editor-first-name'), 'Meera');
      for (const tier of ['phone', 'desktop'] as const) {
        resizeTo(tier);
        expect(part('first-name')).toHaveValue('Meera');
      }
    });
  });

  it('resizes the chat with the arrow keys in the reading direction, double-click resets', async () => {
    await openAnaya();
    const handle = screen.getByRole('separator', { name: 'Resize panel' });
    expect(handle).toHaveAttribute('aria-valuenow', '420');
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(useDevicePrefsStore.getState().leadChatWidth).toBe(440);
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(useDevicePrefsStore.getState().leadChatWidth).toBe(400);
    fireEvent.doubleClick(handle);
    expect(useDevicePrefsStore.getState().leadChatWidth).toBe(420);
  });

  it('shows one pane at a time on a phone, Chat first', async () => {
    viewport.tier = 'phone';
    renderLeadsRoutes(`${LEADS}/${ANAYA.id}`, LeadsPage);
    const tabs = await screen.findByRole('tablist', { name: 'Lead panels' });
    expect(within(tabs).getByRole('tab', { name: 'Chat' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByTestId('lead-drawer-chat')).toBeInTheDocument();
    // No resize handle on a phone: the pane is the screen.
    expect(screen.queryByRole('separator', { name: 'Resize panel' })).toBeNull();
    await userEvent.setup().click(within(tabs).getByRole('tab', { name: 'Details' }));
    expect(
      await screen.findByRole('region', { name: 'Lead details' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('lead-drawer-chat')).toBeNull();
  });

  it('books an appointment from the chat: the form stacks on the lead’s contact, step 1 collapsed', async () => {
    const user = userEvent.setup();
    world.leads = [leadRecord({ interests: ['lhr'] })];
    const { drawer } = await openAnaya();
    const chat = within(drawer).getByTestId('lead-drawer-chat');
    await user.click(await within(chat).findByTestId('chat-book'));
    const booking = await screen.findByTestId('new-appointment-drawer');
    expect(within(booking).getByTestId('new-appointment-drawer-title')).toHaveTextContent(
      'New appointment',
    );
    // Who is the lead's contact, read by its id.
    expect(
      await within(booking).findByTestId('appointment-form-who-card'),
    ).toHaveTextContent('Anaya Desai');
    expect(fetchContact).toHaveBeenLastCalledWith(ANAYA.contactId);
    // A laser interest books LHR Treatment for 20 minutes, today, Date & time open.
    const details = within(booking).getByTestId('appointment-form-details');
    expect(details).toHaveAttribute('data-open', 'false');
    expect(details).toHaveTextContent('LHR Treatment');
    expect(details).toHaveTextContent('20 min');
    expect(within(booking).getByTestId('appointment-form-slot')).toHaveAttribute(
      'data-open',
      'true',
    );
    expect(within(booking).getByTestId('appointment-form-quick-today')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Closing the form leaves the lead open behind it.
    await user.click(within(booking).getByTestId('new-appointment-drawer-close'));
    await waitFor(() =>
      expect(screen.queryByTestId('new-appointment-drawer')).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId('lead-drawer')).toBeInTheDocument();
  });

  it('books a Consultation for a lead with no laser interest', async () => {
    const user = userEvent.setup();
    const { drawer } = await openAnaya();
    const chat = within(drawer).getByTestId('lead-drawer-chat');
    await user.click(await within(chat).findByTestId('chat-book'));
    const booking = await screen.findByTestId('new-appointment-drawer');
    await within(booking).findByTestId('appointment-form-who-card');
    expect(within(booking).getByTestId('appointment-form-details')).toHaveTextContent(
      'Consultation',
    );
  });

  it('books from Progress: the Booked step opens the form on the lead’s contact, locked', async () => {
    const user = userEvent.setup();
    const { drawer } = await openAnaya();
    const step = within(drawer).getByTestId('lead-drawer-step-appointment_scheduled');
    expect(step).toHaveTextContent('Book');
    await user.click(step);
    const booking = await screen.findByTestId('new-appointment-drawer');
    const who = await within(booking).findByTestId('appointment-form-who-card');
    expect(who).toHaveTextContent('Anaya Desai');
    // The person is the lead's: the booking moves this lead, so the card offers no Change.
    await user.hover(within(who).getByRole('button', { name: /Anaya Desai/ }));
    const card = await screen.findByRole('dialog', { name: 'Contact' });
    expect(
      within(card).getByRole('button', { name: 'Edit contact' }),
    ).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Change contact' })).toBeNull();
  });

  it('shows the booking still to happen on Progress — Cancel asks why, Reschedule opens it', async () => {
    const user = userEvent.setup();
    world.leads = [leadRecord({ status: 'appointment_scheduled' })];
    bookings.rows = [
      appointmentRow({
        contactId: ANAYA.contactId,
        leadId: ANAYA.id,
        status: 'cancelled',
      }),
      appointmentRow({
        id: 'appt_anaya0000000000000000',
        contactId: ANAYA.contactId,
        leadId: ANAYA.id,
        startTime: '11:00',
      }),
    ];
    const { drawer } = await openAnaya();
    const booked = within(drawer).getByTestId('lead-drawer-next-step');
    await waitFor(() =>
      expect(within(booked).getByTestId('lead-drawer-booking')).toHaveTextContent(
        /Tomorrow · 11:00.*Consultation/i,
      ),
    );
    // Booked: the earlier steps wait for the cancel (clinozy-be L11).
    expect(within(drawer).getByTestId('lead-drawer-step-follow_up')).toBeDisabled();

    await user.click(within(booked).getByRole('button', { name: 'Cancel appointment' }));
    expect(await screen.findByText('Cancel this appointment?')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByText('Cancel this appointment?')).not.toBeInTheDocument(),
    );

    await user.click(within(booked).getByRole('button', { name: 'Reschedule' }));
    expect(await screen.findByTestId('appointment-drawer')).toBeInTheDocument();
  });

  it('offers no booking from the chat without the right to book', async () => {
    access.book = false;
    const { drawer } = await openAnaya();
    const chat = within(drawer).getByTestId('lead-drawer-chat');
    await within(chat).findByText(/^Lead created/);
    expect(within(chat).queryByTestId('chat-book')).not.toBeInTheDocument();
    expect(screen.queryByTestId('new-appointment-drawer')).not.toBeInTheDocument();
    expect(
      within(drawer).getByTestId('lead-drawer-step-appointment_scheduled'),
    ).toBeDisabled();
  });

  // QA-07's pattern: a member who reads the stream but may not write it had a composer the server
  // refused.
  it('holds Send WhatsApp until the details arrive, then opens on Log call the first time (bug 22)', async () => {
    let answer: () => void = () => {};
    vi.mocked(fetchContact).mockReturnValue(
      new Promise((resolve) => {
        answer = () =>
          resolve(
            contactRecord({
              phones: [{ phone: '+919879521034', isPrimary: true, isOnWhatsapp: false }],
            }),
          );
      }),
    );
    const { drawer } = await openAnaya();
    expect(await within(drawer).findByTestId('chat-send')).toBeDisabled();
    await act(async () => answer());
    await waitFor(() =>
      expect(within(drawer).getByTestId('chat-send')).toHaveTextContent('Log call'),
    );
    expect(within(drawer).getByTestId('chat-send')).toBeEnabled();
  });

  it('limit 22-c: offers WhatsApp at once to a role without contact:read', async () => {
    access.contact = false;
    vi.mocked(fetchContact).mockReturnValue(new Promise(() => {}));
    const { drawer } = await openAnaya();
    const send = await within(drawer).findByTestId('chat-send');
    expect(send).toHaveTextContent('Send WhatsApp');
    expect(send).toBeEnabled();
  });

  it('reads the chat without a composer for a member who may not write it', async () => {
    access.write = false;
    const { drawer } = await openAnaya();
    const chat = within(drawer).getByTestId('lead-drawer-chat');
    await within(chat).findByText(/^Lead created/);
    expect(within(chat).queryByTestId('chat-textarea')).not.toBeInTheDocument();
    expect(within(chat).queryByTestId('chat-send')).not.toBeInTheDocument();
  });

  // Decided with the owner: a member who may not read the person's stream sees no chat at all.
  it('is the details alone for a member who may not read the stream — no chat, no thread read', async () => {
    access.read = false;
    const { drawer } = await openAnaya();
    expect(
      within(drawer).getByRole('region', { name: 'Lead details' }),
    ).toBeInTheDocument();
    expect(within(drawer).queryByTestId('lead-drawer-chat')).not.toBeInTheDocument();
    expect(fetchContactThread).not.toHaveBeenCalled();
  });

  it('has no accessibility violations', async () => {
    const { drawer } = await openAnaya();
    await within(drawer).findByText(/^Lead created/);
    expect(
      await axe(drawer, { rules: { region: { enabled: false } } }),
    ).toHaveNoViolations();
  });
});
