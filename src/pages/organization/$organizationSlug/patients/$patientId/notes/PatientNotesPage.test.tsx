import { onlineManager } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type { OrganizationPermission } from '@/core/types/permissions.ts';
import type { Role } from '@/shared/api/app/app-schema.ts';
import type { ContactActivityEntry } from '@/shared/api/app/contact-activities-api.ts';
import { clearAccessToken, setAccessToken } from '@/shared/auth/token.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { clearDrafts } from '@/shared/hooks/useKeptDraft/index.ts';
import { resetOutboxes } from '@/shared/hooks/useThread/index.ts';
import { DOCTOR_ARJUN, DOCTOR_NISHA } from '@/tests/utils/appointment-doubles.ts';
import { fsi } from '@/tests/utils/bidi-marks.ts';
import { patientFile, TEST_CONTACT_ID } from '@/tests/utils/patient-doubles.ts';

import {
  renderInPatientFile,
  resetPatientFile,
} from '../__tests__/integration/patient-file-test-router.tsx';
import { PatientNotesPage } from './PatientNotesPage.tsx';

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
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));

/** The person's notes as clinozy-be holds them, newest first — a page of `pageSize`. */
const server = vi.hoisted(() => ({
  notes: [] as ContactActivityEntry[],
  pageSize: 25,
  failRead: false,
  refuseNext: false,
  /** What a send waits for before it answers. */
  hold: undefined as Promise<void> | undefined,
}));
vi.mock('@/shared/api/app/contact-activities-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listContactActivities: vi.fn(async ({ after }: { after?: string }) => {
    if (server.failRead) throw new Error('offline');
    const start = Number(after ?? 0);
    const end = start + server.pageSize;
    return {
      rows: structuredClone(server.notes.slice(start, end)),
      next: end < server.notes.length ? String(end) : null,
      hasMore: end < server.notes.length,
      total: start === 0 ? server.notes.length : null,
    };
  }),
  sendContactActivity: vi.fn(async ({ body }: { body: string }) => {
    await server.hold;
    if (server.refuseNext) {
      server.refuseNext = false;
      throw new Error('refused');
    }
    server.notes.unshift(
      note('msg_new', body, DOCTOR_NISHA.id, '2026-10-03T06:00:00.000Z'),
    );
    return {
      id: 'msg_new',
      channel: 'note',
      direction: 'sent',
      body,
      deliveryStatus: 'sent',
      isSystem: false,
      authorId: DOCTOR_NISHA.id,
      taskId: null,
      sentAt: '2026-10-03T06:00:00.000Z',
    };
  }),
}));
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchTeamDirectory: vi.fn(async () => [DOCTOR_NISHA, DOCTOR_ARJUN]),
}));
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(async () => DOCTOR_NISHA.id),
}));

import {
  listContactActivities,
  sendContactActivity,
} from '@/shared/api/app/contact-activities-api.ts';

/** A team note of Priya's person. */
function note(
  id: string,
  body: string,
  authorId: string,
  occurredAt: string,
): ContactActivityEntry {
  return { id, type: 'note', group: 'messages', body, occurredAt, authorId, link: null };
}

const NEWEST = note(
  'msg_peel',
  'Patient suggested the peel package, will decide after first session',
  DOCTOR_ARJUN.id,
  '2026-10-02T10:09:00.000Z',
);
const OLDEST = note(
  'msg_visit',
  'Clinic visited',
  DOCTOR_NISHA.id,
  '2026-09-24T05:00:00.000Z',
);

/** Says when the member's access is known — before then every gate reads "not allowed". */
function AccessProbe() {
  const access = useAppAccess();
  return access.isResolved ? <span data-testid="access-resolved" /> : null;
}

/** A member who reads the whole file and writes nothing in it — no preset is that narrow. */
const READS_ONLY: OrganizationPermission[] = [
  'organization:read',
  'patient:read',
  'patient:clinical_record:read',
  'contact_activity:read',
  'appointment:read',
];

async function openNotes(
  role: Role = 'admin',
  codes?: readonly OrganizationPermission[],
) {
  const user = userEvent.setup();
  const view = renderInPatientFile(
    <>
      <PatientNotesPage />
      <AccessProbe />
    </>,
    { file: patientFile(), section: 'notes', role, codes },
  );
  await screen.findByTestId('access-resolved');
  return { user, ...view };
}
const cards = () => screen.findAllByTestId(/^patient-note-msg_/);

beforeEach(() => {
  vi.resetAllMocks();
  server.notes = [NEWEST, OLDEST];
  server.pageSize = 25;
  server.failRead = false;
  server.refuseNext = false;
  server.hold = undefined;
});
afterEach(() => {
  clearDrafts();
  resetOutboxes();
  resetPatientFile();
});

/** Whether closing the tab would ask first. */
const asksBeforeClosing = () =>
  !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

describe('PatientNotesPage (§6 #3)', () => {
  it('lists the person’s notes newest first, with who wrote them and when (H:834)', async () => {
    const { container } = await openNotes();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Team notes' }),
    ).toBeInTheDocument();
    const [newest, oldest] = await cards();
    if (!(newest && oldest)) throw new Error('no notes');
    expect(newest).toHaveTextContent(
      'Patient suggested the peel package, will decide after first session',
    );
    // The author and the time are isolated: "Arjun R." keeps its full stop at its end.
    expect(
      within(newest).getByText(new RegExp(`^${fsi('Arjun R\\.')} · `)),
    ).toBeInTheDocument();
    expect(oldest).toHaveTextContent('Clinic visited');
    expect(listContactActivities).toHaveBeenCalledWith({
      contactId: TEST_CONTACT_ID,
      filter: { type: ['note'] },
      limit: 25,
      after: undefined,
    });
    // No delete and no Undo: the API has no way back for a note (G4).
    expect(screen.queryByRole('button', { name: 'Delete note' })).not.toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows an added note as "Sending…" until the server has it; an empty one does nothing', async () => {
    let land: () => void = () => undefined;
    server.hold = new Promise((resolve) => {
      land = resolve;
    });
    const { user } = await openNotes();
    await cards();
    const input = screen.getByRole('textbox', { name: 'New note' });
    await user.click(screen.getByTestId('patient-notes-add'));
    expect(sendContactActivity).not.toHaveBeenCalled();

    await user.type(input, '  call before the next session ');
    await user.click(screen.getByTestId('patient-notes-add'));
    expect(input).toHaveValue('');
    // On top before the answer lands, its author the signed-in member — and never as saved.
    const sending = (await screen.findByText('call before the next session')).closest(
      '[data-slot="card"]',
    );
    expect(sending).toHaveTextContent('Sending…');
    expect(sending).toHaveTextContent('Nisha S.');
    expect(await cards()).toHaveLength(2);
    expect(sendContactActivity).toHaveBeenCalledWith({
      contactId: TEST_CONTACT_ID,
      channel: 'note',
      body: 'call before the next session',
      idempotencyKey: expect.any(String),
    });

    land();
    await waitFor(async () => expect(await cards()).toHaveLength(3));
    expect(screen.queryByText('Sending…')).not.toBeInTheDocument();
    expect(screen.getAllByText('call before the next session')).toHaveLength(1);
  });

  it('asks before the tab closes while a note is not saved (bug 67)', async () => {
    setAccessToken('header.payload.signature');
    onlineManager.setOnline(false);
    try {
      const { user } = await openNotes();
      expect(asksBeforeClosing()).toBe(false);
      await user.type(
        await screen.findByRole('textbox', { name: 'New note' }),
        'Allergic to penicillin',
      );
      await user.click(screen.getByTestId('patient-notes-add'));
      // Without internet the write waits: nothing is sent, and the note says so.
      expect(await screen.findByText('Sending…')).toBeInTheDocument();
      expect(sendContactActivity).not.toHaveBeenCalled();
      expect(asksBeforeClosing()).toBe(true);
    } finally {
      onlineManager.setOnline(true);
    }
    await waitFor(() => expect(sendContactActivity).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('Sending…')).not.toBeInTheDocument());
    expect(asksBeforeClosing()).toBe(false);
    clearAccessToken();
  });

  it('keeps a refused note in the list with Retry while the next one is typed (bug 74)', async () => {
    server.refuseNext = true;
    const { user, container } = await openNotes();
    await cards();
    const input = screen.getByRole('textbox', { name: 'New note' });
    await user.type(input, 'Allergic to lidocaine');
    await user.click(screen.getByTestId('patient-notes-add'));
    await user.type(input, 'Call');
    expect(await screen.findByText('Not sent')).toBeInTheDocument();
    expect(notifyMock.error).toHaveBeenCalled();
    expect(input).toHaveValue('Call');
    expect(screen.getByText('Allergic to lidocaine')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(async () => expect(await cards()).toHaveLength(3));
    expect(screen.queryByText('Not sent')).not.toBeInTheDocument();
    expect(input).toHaveValue('Call');
    // One note, one key: a first try whose answer was lost is not written twice.
    const keys = vi
      .mocked(sendContactActivity)
      .mock.calls.map(([sent]) => sent.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(1);
  });

  it('keeps a half-typed note while another section is open (bug 81)', async () => {
    const { user, unmount } = await openNotes();
    await user.type(
      await screen.findByRole('textbox', { name: 'New note' }),
      'Mother has thyroid.',
    );
    unmount();
    await openNotes();
    expect(await screen.findByRole('textbox', { name: 'New note' })).toHaveValue(
      'Mother has thyroid.',
    );
  });

  it('reads a page at a time — "Load more" reads the next', async () => {
    server.pageSize = 1;
    const { user } = await openNotes();
    expect(await cards()).toHaveLength(1);
    await user.click(screen.getByTestId('patient-notes-more'));
    await waitFor(async () => expect(await cards()).toHaveLength(2));
    expect(screen.queryByTestId('patient-notes-more')).not.toBeInTheDocument();
  });

  it('gives a member who only reads the file the notes alone', async () => {
    await openNotes('admin', READS_ONLY);
    expect(await cards()).toHaveLength(2);
    expect(screen.queryByRole('textbox', { name: 'New note' })).not.toBeInTheDocument();
  });

  it('asks nothing for a member who may not read the stream', async () => {
    await openNotes('accountant');
    expect(screen.queryByRole('textbox', { name: 'New note' })).not.toBeInTheDocument();
    expect(listContactActivities).not.toHaveBeenCalled();
  });

  it('says so when the person has no notes, and when the read failed, with Retry', async () => {
    server.notes = [];
    const { unmount } = await openNotes();
    expect(await screen.findByText('No notes yet')).toBeInTheDocument();
    unmount();

    server.failRead = true;
    const { user } = await openNotes();
    const retry = await screen.findByTestId('retry-button');
    server.failRead = false;
    server.notes = [OLDEST];
    await user.click(retry);
    expect(await screen.findByText('Clinic visited')).toBeInTheDocument();
  });
});
