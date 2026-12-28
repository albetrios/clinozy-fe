import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ActivitiesApiModule from '@/shared/api/app/contact-activities-api.ts';
import {
  CONTACT_NOTES_FILTER,
  type ContactActivityEntry,
  type ContactActivityPage,
  listContactActivities,
  sendContactActivity,
} from '@/shared/api/app/contact-activities-api.ts';
import type { ChatMessage } from '@/shared/api/app/messages-contracts.ts';
import { clearDrafts } from '@/shared/hooks/useKeptDraft/index.ts';
import { resetOutboxes } from '@/shared/hooks/useThread/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { TEST_CONTACT_ID } from '@/tests/utils/patient-doubles.ts';

import {
  useContactActivities,
  useContactActivityAccess,
  useNoteComposer,
} from './useContactActivities.ts';

vi.mock('@/shared/api/app/contact-activities-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof ActivitiesApiModule>()),
  listContactActivities: vi.fn(),
  sendContactActivity: vi.fn(),
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

/** The access in force: the codes of the member, or of the role a View-as preview shows. */
const access = vi.hoisted(() => ({
  isResolved: true,
  previewRole: null as string | null,
  codes: new Set<string>(),
}));
vi.mock('@/shared/hooks/useAppAccess/index.ts', () => ({
  useAppAccess: () => ({
    previewRole: access.previewRole,
    isResolved: access.isResolved,
    can: () => false,
    canCode: (code: string) => access.codes.has(code),
    viewableSections: [],
  }),
}));

/** A team note of Priya's. */
const note = (id: string, body: string, at = '2026-10-03T04:00:00.000Z') =>
  ({
    id,
    type: 'note',
    group: 'messages',
    body,
    occurredAt: at,
    authorId: 'mem_riya00000000000000000',
    link: null,
  }) satisfies ContactActivityEntry;

const page = (
  rows: ContactActivityEntry[],
  more: Partial<ContactActivityPage> = {},
): ContactActivityPage => ({
  rows,
  next: null,
  hasMore: false,
  total: rows.length,
  ...more,
});

function wrapper() {
  const client = new QueryClient({
    // As the app's client: a write fails at once offline unless it says it waits.
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false, networkMode: 'always' },
    },
  });
  return {
    client,
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  signInTestMember();
  access.isResolved = true;
  access.previewRole = null;
  access.codes = new Set();
});
afterEach(() => {
  clearDrafts();
  resetOutboxes();
  useOrganizationStore.getState().clearOrganization();
});

describe('useContactActivities', () => {
  it('reads a filter a page at a time, newest first, with the server’s total, and Load more', async () => {
    vi.mocked(listContactActivities)
      .mockResolvedValueOnce(
        page([note('msg_b', 'Second')], { next: 'cursor-2', hasMore: true, total: 2 }),
      )
      .mockResolvedValueOnce(page([note('msg_a', 'First')], { total: null }));
    const { wrapper: Wrapper } = wrapper();
    const { result } = renderHook(
      () => useContactActivities(TEST_CONTACT_ID, CONTACT_NOTES_FILTER, { limit: 1 }),
      { wrapper: Wrapper },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(listContactActivities).toHaveBeenCalledWith({
      contactId: TEST_CONTACT_ID,
      filter: { type: ['note'] },
      limit: 1,
      after: undefined,
    });
    expect(result.current.entries.map((entry) => entry.body)).toEqual(['Second']);
    expect(result.current.total).toBe(2);
    expect(result.current.hasNextPage).toBe(true);

    act(() => result.current.fetchNextPage());
    act(() => result.current.fetchNextPage());
    await waitFor(() =>
      expect(result.current.entries.map((entry) => entry.body)).toEqual([
        'Second',
        'First',
      ]),
    );
    expect(listContactActivities).toHaveBeenCalledTimes(2);
    expect(listContactActivities).toHaveBeenLastCalledWith(
      expect.objectContaining({ after: 'cursor-2' }),
    );
    expect(result.current.hasNextPage).toBe(false);
    // The first page's total stands.
    expect(result.current.total).toBe(2);
  });

  it('asks nothing without a contact, an organization, or when it may not read', async () => {
    const { wrapper: Wrapper } = wrapper();
    renderHook(() => useContactActivities(undefined, {}, { limit: 3 }), {
      wrapper: Wrapper,
    });
    renderHook(
      () => useContactActivities(TEST_CONTACT_ID, {}, { limit: 3, enabled: false }),
      { wrapper: Wrapper },
    );
    useOrganizationStore.getState().clearOrganization();
    renderHook(() => useContactActivities(TEST_CONTACT_ID, {}, { limit: 3 }), {
      wrapper: Wrapper,
    });
    await act(async () => undefined);
    expect(listContactActivities).not.toHaveBeenCalled();
  });

  it('says it failed in place — the screen offers Retry', async () => {
    vi.mocked(listContactActivities)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(page([note('msg_a', 'Back')]));
    const { wrapper: Wrapper } = wrapper();
    const { result } = renderHook(
      () => useContactActivities(TEST_CONTACT_ID, {}, { limit: 3 }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.isError).toBe(true));
    act(() => result.current.refetch());
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
  });
});

describe('useNoteComposer (§6 #3)', () => {
  const sent: ChatMessage = {
    id: 'msg_new',
    channel: 'note',
    direction: 'sent',
    body: 'Call before the next session',
    deliveryStatus: 'sent',
    isSystem: false,
    authorId: 'mem_riya00000000000000000',
    taskId: null,
    sentAt: '2026-10-03T05:00:00.000Z',
  };

  function renderNotes() {
    const view = wrapper();
    const notes = renderHook(
      () => ({
        list: useContactActivities(TEST_CONTACT_ID, CONTACT_NOTES_FILTER, { limit: 3 }),
        composer: useNoteComposer(TEST_CONTACT_ID),
      }),
      { wrapper: view.wrapper },
    );
    return { ...view, ...notes };
  }

  it('holds a note as unsent until the server has it, then it tops the list with no gap', async () => {
    let answer: ((message: ChatMessage) => void) | undefined;
    vi.mocked(sendContactActivity).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    vi.mocked(listContactActivities)
      .mockResolvedValueOnce(page([note('msg_old', 'Earlier')]))
      // The read after the write is slow: the note must not vanish meanwhile.
      .mockImplementationOnce(() => new Promise(() => undefined));
    const { result } = renderNotes();
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));

    act(() => result.current.composer.setText(' Call before the next session '));
    act(() => result.current.composer.submit());
    expect(result.current.composer.text).toBe('');
    // A note on its way stands for the signed-in member (`useStaffLookup` reads '').
    expect(result.current.composer.unsent).toEqual([
      {
        note: expect.objectContaining({
          type: 'note',
          authorId: '',
          body: 'Call before the next session',
        }),
        state: 'sending',
      },
    ]);
    expect(result.current.list.entries.map((entry) => entry.id)).toEqual(['msg_old']);
    await waitFor(() => expect(sendContactActivity).toHaveBeenCalledTimes(1));

    await act(async () => answer?.(sent));
    expect(result.current.composer.unsent).toEqual([]);
    expect(result.current.list.entries.map((entry) => entry.id)).toEqual([
      'msg_new',
      'msg_old',
    ]);
    expect(result.current.list.total).toBe(2);
  });

  it('saves an offline note on the person it was written for, whoever is on screen by then', async () => {
    vi.mocked(listContactActivities).mockResolvedValue(page([]));
    vi.mocked(sendContactActivity).mockResolvedValue(sent);
    const { wrapper: Wrapper } = wrapper();
    const other = 'con_other0000000000000000';
    onlineManager.setOnline(false);
    try {
      const { result, rerender } = renderHook(({ id }) => useNoteComposer(id), {
        wrapper: Wrapper,
        initialProps: { id: TEST_CONTACT_ID },
      });
      act(() => result.current.setText('Allergic to penicillin'));
      act(() => result.current.submit());
      rerender({ id: other });
      expect(result.current.unsent).toEqual([]);
      await act(async () => onlineManager.setOnline(true));
    } finally {
      onlineManager.setOnline(true);
    }
    await waitFor(() => expect(sendContactActivity).toHaveBeenCalledTimes(1));
    expect(vi.mocked(sendContactActivity).mock.calls[0]?.[0].contactId).toBe(
      TEST_CONTACT_ID,
    );
  });

  it('shows a note saved while the first read was still out — that read is asked again', async () => {
    const firstRead: ((value: ContactActivityPage) => void)[] = [];
    vi.mocked(listContactActivities)
      .mockImplementationOnce(() => new Promise((resolve) => firstRead.push(resolve)))
      .mockResolvedValue(page([note('msg_new', 'Call before the next session')]));
    vi.mocked(sendContactActivity).mockResolvedValue(sent);
    const { result } = renderNotes();
    act(() => result.current.composer.setText('Call before the next session'));
    await act(async () => result.current.composer.submit());
    // The old answer, without the note, lands last.
    await act(async () => firstRead[0]?.(page([])));
    await waitFor(() =>
      expect(result.current.list.entries.map((entry) => entry.id)).toEqual(['msg_new']),
    );
    expect(result.current.composer.unsent).toEqual([]);
  });

  it('gives up a refused note on Discard', async () => {
    vi.mocked(listContactActivities).mockResolvedValue(page([]));
    vi.mocked(sendContactActivity).mockRejectedValue(new Error('refused'));
    const { result } = renderNotes();
    act(() => result.current.composer.setText('Too late'));
    await act(async () => result.current.composer.submit());
    await waitFor(() => expect(result.current.composer.unsent[0]?.state).toBe('failed'));
    act(() => result.current.composer.unsent[0]?.discard?.());
    expect(result.current.composer.unsent).toEqual([]);
  });

  it('sends nothing for a blank note', () => {
    vi.mocked(listContactActivities).mockResolvedValue(page([]));
    const { result } = renderNotes();
    act(() => result.current.composer.setText('   '));
    act(() => result.current.composer.submit());
    expect(result.current.composer.unsent).toEqual([]);
    expect(sendContactActivity).not.toHaveBeenCalled();
  });
});

describe('useContactActivityAccess', () => {
  it('follows the member’s own codes', () => {
    access.codes = new Set(['contact_activity:read']);
    const { result, rerender } = renderHook(() => useContactActivityAccess());
    expect(result.current).toEqual({ reads: true, writes: false });
    access.codes = new Set(['contact_activity:read', 'contact_activity:create']);
    rerender();
    expect(result.current).toEqual({ reads: true, writes: true });
  });

  it('previews a role by that role’s own codes', () => {
    access.previewRole = 'rol_therapist';
    access.codes = new Set(['contact_activity:read']);
    const { result } = renderHook(() => useContactActivityAccess());
    expect(result.current).toEqual({ reads: true, writes: false });
  });

  it('allows nothing until the access has answered', () => {
    access.isResolved = false;
    access.codes = new Set(['contact_activity:read', 'contact_activity:create']);
    const { result } = renderHook(() => useContactActivityAccess());
    expect(result.current).toEqual({ reads: false, writes: false });
  });
});
