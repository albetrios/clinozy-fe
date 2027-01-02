import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type * as RouterModule from '@tanstack/react-router';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import arErrors from '@/locales/ar/errors.json';
import { commandSearchQueryKeys } from '@/shared/api/app/command-search-api.ts';
import { contactQueryKeys } from '@/shared/api/app/contacts-api.ts';
import type * as LeadsApiModule from '@/shared/api/app/leads-api.ts';
import {
  addLeadInvolved,
  claimLead,
  countOpenLeadTasks,
  countUnrepliedLeads,
  createLead,
  deleteLead,
  fetchLead,
  leadQueryKeys,
  listLeads,
  releaseLead,
  removeLeadInvolved,
  restoreLead,
  updateLead,
} from '@/shared/api/app/leads-api.ts';
import type { LeadFields, LeadRecord } from '@/shared/api/app/leads-contracts.ts';
import { messageQueryKeys } from '@/shared/api/app/messages-api.ts';
import { taskQueryKeys } from '@/shared/api/app/tasks-api.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import type * as NotifyModule from '@/shared/notify/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';

import {
  openLeadRefusalNotice,
  useAssignLead,
  useClaimLead,
  useCreateLead,
  useDeleteLead,
  useLead,
  useLeadList,
  useMoveLead,
  useOpenLeadTasks,
  useReleaseLead,
  useRestoreLead,
  useSetLeadInvolved,
  useUnrepliedLeadCount,
  useUpdateLead,
} from './useLeads.ts';

const routerDouble = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof RouterModule>()),
  useRouter: () => routerDouble,
}));
vi.mock('@/shared/api/app/leads-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof LeadsApiModule>()),
  listLeads: vi.fn(),
  fetchLead: vi.fn(),
  countUnrepliedLeads: vi.fn(),
  countOpenLeadTasks: vi.fn(),
  createLead: vi.fn(),
  updateLead: vi.fn(),
  claimLead: vi.fn(),
  addLeadInvolved: vi.fn(),
  removeLeadInvolved: vi.fn(),
  releaseLead: vi.fn(),
  deleteLead: vi.fn(),
  restoreLead: vi.fn(),
}));
vi.mock('@/shared/notify/index.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof NotifyModule>()),
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), undo: vi.fn() },
}));

const RIYA = 'mem_riya00000000000000000';
const NIDHI = 'mem_nidhi0000000000000000';

/** A pipeline lead: New, WhatsApp, Clinical, Nidhi's. */
function leadRecord(overrides: Partial<LeadRecord> = {}): LeadRecord {
  return {
    id: 'lead_anaya0000000000000000',
    leadNumber: 2363,
    contactId: 'con_anaya0000000000000000',
    person: {
      contactNumber: 10234,
      firstName: 'Anaya',
      lastName: 'Desai',
      name: 'Anaya Desai',
      primaryPhone: '+919879521034',
      defaultChannel: 'whatsapp',
    },
    name: 'Anaya Desai',
    phone: '+919879521034',
    patientId: null,
    status: 'new',
    source: 'whatsapp',
    interests: ['clinical'],
    kind: 'enquiry',
    retargetReason: null,
    ownerId: NIDHI,
    involvedIds: [],
    heldUntil: '2026-10-05T04:30:00.000Z',
    followUpAt: null,
    branchId: null,
    notes: null,
    lastActivityAt: '2026-10-02T04:30:00.000Z',
    isAwaitingReply: false,
    createdAt: '2026-09-30T04:30:00.000Z',
    updatedAt: '2026-10-02T04:30:00.000Z',
    ...overrides,
  };
}

const ANAYA = leadRecord();
const KABIR = leadRecord({
  id: 'lead_kabir0000000000000000',
  leadNumber: 2364,
  contactId: 'con_kabir0000000000000000',
  name: 'Kabir Mehta',
  ownerId: null,
});
const POONAM = leadRecord({
  id: 'lead_poonam000000000000000',
  leadNumber: 2362,
  contactId: 'con_poonam000000000000000',
  name: 'Poonam Balar',
  ownerId: RIYA,
});

/** What a create sends. */
const NEW_FIELDS: LeadFields = {
  status: 'new',
  source: 'walk_in',
  interests: ['peel'],
  ownerId: RIYA,
  involvedIds: [],
  followUpAt: null,
  branchId: null,
  notes: null,
};

/** The server the mocked api serves: its leads, a page size, a write held until let go. */
const server = {
  leads: [] as LeadRecord[],
  pageSize: 2,
  hold: null as Promise<void> | null,
  failList: false,
};

/** Hold the next writes until the returned function lets them land. */
function holdWrites(): () => void {
  let release: () => void = () => undefined;
  server.hold = new Promise((resolve) => {
    release = resolve;
  });
  return release;
}

/** The lead on the server with this id. */
function stored(id: string): LeadRecord {
  const lead = server.leads.find((candidate) => candidate.id === id);
  if (!lead) throw new Error(`no lead ${id}`);
  return lead;
}

/** Replace a lead on the server with its change applied. */
function patchStored(id: string, patch: Partial<LeadRecord>): LeadRecord {
  const saved = { ...stored(id), ...patch, updatedAt: '2026-10-03T04:30:00.000Z' };
  server.leads = server.leads.map((lead) => (lead.id === id ? saved : lead));
  return saved;
}

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** The All list beside the write under test, sharing one cache. */
function renderWithList<T>(useWrite: () => T) {
  return renderHook(
    () => ({ list: useLeadList({ view: 'all', viewerId: RIYA }), write: useWrite() }),
    { wrapper },
  );
}

const namesOf = (rows: readonly LeadRecord[]) => rows.map((row) => row.name);

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  signInTestMember();
  Object.assign(server, {
    leads: [ANAYA, KABIR, POONAM],
    pageSize: 2,
    hold: null,
    failList: false,
  });
  for (const fn of Object.values(notify)) vi.mocked(fn).mockReset();

  vi.mocked(listLeads).mockImplementation(async (_params, after) => {
    if (server.failList) throw new Error('connection dropped');
    const start = after ? Number(after.replace('cursor-', '')) : 0;
    const end = start + server.pageSize;
    return {
      rows: server.leads.slice(start, end),
      next: end < server.leads.length ? `cursor-${end}` : null,
      total: server.leads.length,
    };
  });
  vi.mocked(fetchLead).mockImplementation(async (id) => stored(id));
  vi.mocked(countUnrepliedLeads).mockResolvedValue(3);
  vi.mocked(countOpenLeadTasks).mockResolvedValue(2);
  vi.mocked(createLead).mockImplementation(async ({ fields }) => {
    const created = leadRecord({
      ...fields,
      id: 'lead_hetal0000000000000000',
      leadNumber: 2386,
      name: 'Hetal Parmar',
    });
    server.leads = [created, ...server.leads];
    return created;
  });
  vi.mocked(updateLead).mockImplementation(async ({ leadId, fields }) =>
    patchStored(leadId, fields),
  );
  vi.mocked(claimLead).mockImplementation(async (leadId) => {
    const { ownerId, involvedIds } = stored(leadId);
    return patchStored(leadId, {
      ownerId: RIYA,
      involvedIds: ownerId ? [...involvedIds, ownerId] : involvedIds,
    });
  });
  vi.mocked(addLeadInvolved).mockImplementation(async ({ leadId, membershipId }) => {
    await server.hold;
    const { involvedIds } = stored(leadId);
    // The server adds the one member to the team as it is now — a no-op when already there.
    return patchStored(leadId, {
      involvedIds: involvedIds.includes(membershipId)
        ? involvedIds
        : [...involvedIds, membershipId],
    });
  });
  vi.mocked(removeLeadInvolved).mockImplementation(async ({ leadId, membershipId }) => {
    await server.hold;
    patchStored(leadId, {
      involvedIds: stored(leadId).involvedIds.filter((id) => id !== membershipId),
    });
  });
  vi.mocked(releaseLead).mockImplementation(async (leadId) =>
    patchStored(leadId, { heldUntil: null }),
  );
  vi.mocked(deleteLead).mockImplementation(async ({ leadId }) => {
    await server.hold;
    server.leads = server.leads.filter((lead) => lead.id !== leadId);
  });
  vi.mocked(restoreLead).mockImplementation(async () => {
    server.leads = [...server.leads, KABIR];
    return KABIR;
  });
});
afterEach(() => {
  cleanup();
  client.clear();
  useOrganizationStore.getState().clearOrganization();
  useAuthStore.setState({ user: null });
});

describe('useLeadList', () => {
  it('reads the list a cursor page at a time, for the params asked', async () => {
    const params = { view: 'mine', viewerId: RIYA } as const;
    const { result } = renderHook(() => useLeadList(params), { wrapper });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(namesOf(result.current.rows)).toEqual(['Anaya Desai', 'Kabir Mehta']);
    expect(result.current.hasNextPage).toBe(true);
    expect(listLeads).toHaveBeenLastCalledWith(params, undefined);

    act(() => result.current.fetchNextPage());

    await waitFor(() => expect(result.current.rows).toHaveLength(3));
    expect(namesOf(result.current.rows).at(-1)).toBe('Poonam Balar');
    expect(result.current.hasNextPage).toBe(false);
    expect(listLeads).toHaveBeenLastCalledWith(params, 'cursor-2');
  });

  it('waits while told to — Mine reads nothing before the viewer is known', () => {
    const { result } = renderHook(
      () => useLeadList({ view: 'mine', viewerId: null }, { enabled: false }),
      { wrapper },
    );
    expect(result.current.isPending).toBe(true);
    expect(listLeads).not.toHaveBeenCalled();
  });

  it('reads nothing outside an organization', () => {
    useOrganizationStore.getState().clearOrganization();
    renderHook(() => useLeadList({ view: 'all', viewerId: RIYA }), { wrapper });
    expect(listLeads).not.toHaveBeenCalled();
  });

  it('answers why a first read failed, with no toast, and reads it again', async () => {
    server.failList = true;
    const { result } = renderHook(() => useLeadList({ view: 'all', viewerId: RIYA }), {
      wrapper,
    });
    await waitFor(() =>
      expect(result.current.failure?.message).toBe('Could not load data.'),
    );
    expect(notify.error).not.toHaveBeenCalled();

    server.failList = false;
    act(() => result.current.failure?.onRetry?.());
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    expect(result.current.failure).toBeNull();
  });

  it('keeps the leads when a later read fails, and says so once, with Retry', async () => {
    const { result } = renderHook(() => useLeadList({ view: 'all', viewerId: RIYA }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    server.failList = true;
    act(() => result.current.refetch());
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.rows).toHaveLength(2);
    expect(result.current.failure).toBeNull();
    expect(notify.error).toHaveBeenCalledTimes(1);
    const [message, options] = vi.mocked(notify.error).mock.lastCall ?? [];
    expect(message).toBe(
      'Couldn’t load this list · connection dropped. Showing the last copy.',
    );
    expect(options).toMatchObject({ id: 'list-error:leads', action: { label: 'Retry' } });

    server.failList = false;
    act(() => options?.action?.onClick?.());
    await waitFor(() => expect(result.current.isError).toBe(false));
    expect(result.current.rows).toHaveLength(2);
  });
});

describe('useLead', () => {
  it('reads one lead, and stays idle without an id', async () => {
    const { result } = renderHook(() => useLead(KABIR.id), { wrapper });
    await waitFor(() => expect(result.current.data?.name).toBe('Kabir Mehta'));
    expect(fetchLead).toHaveBeenCalledWith(KABIR.id);

    const idle = renderHook(() => useLead(undefined), { wrapper });
    expect(idle.result.current.fetchStatus).toBe('idle');
    expect(fetchLead).toHaveBeenCalledTimes(1);
  });
});

describe('useUnrepliedLeadCount', () => {
  it('counts the viewer’s leads awaiting a reply, and stays idle without a viewer', async () => {
    const { result } = renderHook(() => useUnrepliedLeadCount(RIYA), { wrapper });
    await waitFor(() => expect(result.current.data).toBe(3));
    expect(countUnrepliedLeads).toHaveBeenCalledWith(RIYA);

    const idle = renderHook(() => useUnrepliedLeadCount(null), { wrapper });
    expect(idle.result.current.fetchStatus).toBe('idle');
    expect(countUnrepliedLeads).toHaveBeenCalledTimes(1);
  });
});

describe('useOpenLeadTasks', () => {
  it('counts a lead’s open tasks, and stays idle without an id', async () => {
    const { result } = renderHook(() => useOpenLeadTasks(ANAYA.id), { wrapper });
    await waitFor(() => expect(result.current.data).toBe(2));
    expect(countOpenLeadTasks).toHaveBeenCalledWith(ANAYA.id);

    const idle = renderHook(() => useOpenLeadTasks(undefined), { wrapper });
    expect(idle.result.current.fetchStatus).toBe('idle');
    expect(countOpenLeadTasks).toHaveBeenCalledTimes(1);
  });
});

describe('useCreateLead', () => {
  it('creates with the action’s key, says "Lead #2386 created" and lists it first (D28)', async () => {
    const { result } = renderWithList(() => useCreateLead());
    await waitFor(() => expect(result.current.list.isPending).toBe(false));

    await act(() =>
      result.current.write.mutateAsync({
        person: { contactId: 'con_hetal0000000000000000' },
        fields: NEW_FIELDS,
      }),
    );

    expect(createLead).toHaveBeenCalledWith({
      person: { contactId: 'con_hetal0000000000000000' },
      fields: NEW_FIELDS,
      idempotencyKey: expect.any(String),
    });
    expect(notify.success).toHaveBeenCalledWith('Lead #2386 created');
    await waitFor(() => expect(result.current.list.rows[0]?.leadNumber).toBe(2386));
  });

  it('says why a create was refused, and lists nothing new', async () => {
    vi.mocked(createLead).mockRejectedValueOnce(new Error('connection dropped'));
    const { result } = renderHook(() => useCreateLead(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ person: { contactId: ANAYA.contactId }, fields: NEW_FIELDS })
        .catch(() => undefined);
    });
    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(notify.success).not.toHaveBeenCalled();
    expect(server.leads).toHaveLength(3);
  });
});

describe('useMoveLead (D25)', () => {
  it('moves at once with the follow-up time, and Undo puts both back', async () => {
    const { result } = renderHook(() => useMoveLead(), { wrapper });
    const followUpAt = '2026-10-04T05:30:00.000Z';
    await act(() =>
      result.current.mutateAsync({ lead: ANAYA, status: 'follow_up', followUpAt }),
    );
    expect(updateLead).toHaveBeenCalledWith({
      leadId: ANAYA.id,
      fields: { status: 'follow_up', followUpAt },
      expectedUpdatedAt: ANAYA.updatedAt,
      idempotencyKey: expect.any(String),
    });
    expect(notify.undo).toHaveBeenCalledWith(
      expect.stringMatching(/^Anaya Desai → Follow-up · /),
      expect.objectContaining({ onUndo: expect.any(Function) }),
    );
    const undo = vi.mocked(notify.undo).mock.calls[0]?.[1];
    await act(async () => {
      undo?.onUndo();
    });
    await waitFor(() =>
      expect(updateLead).toHaveBeenLastCalledWith(
        expect.objectContaining({
          fields: { status: ANAYA.status, followUpAt: ANAYA.followUpAt },
        }),
      ),
    );
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Anaya Desai → New'));
  });

  it('names a move with no time "<name> → <status>"', async () => {
    const { result } = renderHook(() => useMoveLead(), { wrapper });
    await act(() => result.current.mutateAsync({ lead: ANAYA, status: 'lost' }));
    expect(updateLead).toHaveBeenCalledWith(
      expect.objectContaining({ fields: { status: 'lost' } }),
    );
    expect(notify.undo).toHaveBeenCalledWith('Anaya Desai → Lost', expect.anything());
  });
});

describe('useMoveLead — Undo of a close on a Booked lead (bug 167)', () => {
  const BOOKED = leadRecord({
    status: 'appointment_scheduled',
    followUpAt: '2026-10-06T05:30:00.000Z',
  });

  it.each(['not_interested', 'invalid', 'lost'] as const)(
    'Booked → %s → Undo reopens it as Follow-up with the earlier time — never Booked by hand',
    async (closed) => {
      server.leads = [BOOKED, KABIR, POONAM];
      const { result } = renderHook(() => useMoveLead(), { wrapper });
      await act(() => result.current.mutateAsync({ lead: BOOKED, status: closed }));
      const undo = vi.mocked(notify.undo).mock.calls[0]?.[1];

      await act(async () => {
        undo?.onUndo();
      });

      await waitFor(() => expect(updateLead).toHaveBeenCalledTimes(2));
      expect(updateLead).toHaveBeenLastCalledWith({
        leadId: BOOKED.id,
        fields: { status: 'follow_up', followUpAt: BOOKED.followUpAt },
        // The close's own answer: someone who saved meanwhile gets record_changed.
        expectedUpdatedAt: '2026-10-03T04:30:00.000Z',
        idempotencyKey: expect.any(String),
      });
      await waitFor(() => expect(notify.success).toHaveBeenCalledTimes(1));
      expect(notify.error).not.toHaveBeenCalled();
    },
  );

  it('says "<name> → Booked" when the server books it again — not the earlier follow-up time', async () => {
    server.leads = [BOOKED, KABIR, POONAM];
    const { result } = renderHook(() => useMoveLead(), { wrapper });
    await act(() => result.current.mutateAsync({ lead: BOOKED, status: 'lost' }));
    // The visit still stands: the server turns the Follow-up back into Booked.
    vi.mocked(updateLead).mockImplementationOnce(async ({ leadId, fields }) =>
      patchStored(leadId, { ...fields, status: 'appointment_scheduled' }),
    );
    const undo = vi.mocked(notify.undo).mock.calls[0]?.[1];

    await act(async () => {
      undo?.onUndo();
    });

    await waitFor(() => expect(notify.success).toHaveBeenCalledTimes(1));
    expect(notify.success).toHaveBeenCalledWith('Anaya Desai → Booked');
  });

  it('a double click on Undo sends one move back — no second PATCH, no error', async () => {
    server.leads = [BOOKED, KABIR, POONAM];
    const { result } = renderHook(() => useMoveLead(), { wrapper });
    await act(() => result.current.mutateAsync({ lead: BOOKED, status: 'lost' }));
    const undo = vi.mocked(notify.undo).mock.calls[0]?.[1];

    await act(async () => {
      undo?.onUndo();
      undo?.onUndo();
    });
    await waitFor(() => expect(notify.success).toHaveBeenCalledTimes(1));
    // A late third click, once the first has landed, does nothing either.
    await act(async () => {
      undo?.onUndo();
    });

    expect(updateLead).toHaveBeenCalledTimes(2);
    expect(notify.success).toHaveBeenCalledTimes(1);
    expect(notify.error).not.toHaveBeenCalled();
  });

  it.each(['contacted', 'follow_up', 'no_response'] as const)(
    'Undo from %s puts that status back as it was',
    async (before) => {
      const lead = leadRecord({ status: before, followUpAt: '2026-10-06T05:30:00.000Z' });
      server.leads = [lead];
      const { result } = renderHook(() => useMoveLead(), { wrapper });
      await act(() => result.current.mutateAsync({ lead, status: 'lost' }));
      const undo = vi.mocked(notify.undo).mock.calls[0]?.[1];
      await act(async () => {
        undo?.onUndo();
      });
      await waitFor(() =>
        expect(updateLead).toHaveBeenLastCalledWith(
          expect.objectContaining({
            fields: { status: before, followUpAt: lead.followUpAt },
          }),
        ),
      );
    },
  );
});

describe('⌘K’s search after a lead write (bug 172)', () => {
  const SEARCH = commandSearchQueryKeys.search('org_test', 'hetal');
  const cached = () => {
    client.setQueryData(SEARCH, { organizationId: 'org_test', query: 'hetal' });
  };
  const searchRefreshed = () => client.getQueryState(SEARCH)?.isInvalidated;

  it('a new lead is found at the next search', async () => {
    cached();
    const { result } = renderHook(() => useCreateLead(), { wrapper });
    await act(() =>
      result.current.mutateAsync({
        person: { contactId: 'con_hetal0000000000000000' },
        fields: NEW_FIELDS,
      }),
    );
    expect(searchRefreshed()).toBe(true);
  });

  it('a save and a move refresh it — they can open or close the lead', async () => {
    const { result } = renderHook(
      () => ({ save: useUpdateLead(), move: useMoveLead() }),
      { wrapper },
    );
    cached();
    await act(() =>
      result.current.save.mutateAsync({ lead: ANAYA, fields: { notes: 'x' } }),
    );
    expect(searchRefreshed()).toBe(true);
    cached();
    await act(() => result.current.move.mutateAsync({ lead: ANAYA, status: 'lost' }));
    expect(searchRefreshed()).toBe(true);
  });

  it('an assignment and an involved change leave the people alone — who can be opened is the same', async () => {
    const { result } = renderHook(
      () => ({ assign: useAssignLead(), involve: useSetLeadInvolved() }),
      { wrapper },
    );
    const CONTACTS_LIST = [...contactQueryKeys.all, 'list', 'org_test'];
    const contactsRefreshed = () => client.getQueryState(CONTACTS_LIST)?.isInvalidated;
    cached();
    client.setQueryData(CONTACTS_LIST, []);
    await act(() =>
      result.current.assign.mutateAsync({
        lead: ANAYA,
        ownerId: RIYA,
        ownerName: 'Riya',
      }),
    );
    await act(() =>
      result.current.involve.mutateAsync({
        id: ANAYA.id,
        memberId: RIYA,
        involved: true,
      }),
    );
    expect(searchRefreshed()).toBe(false);
    expect(contactsRefreshed()).toBe(false);
  });

  it('a deleted lead is no longer offered, and a restored one is again', async () => {
    const { result } = renderHook(
      () => ({ remove: useDeleteLead(), restore: useRestoreLead() }),
      { wrapper },
    );
    cached();
    await act(() =>
      result.current.remove.mutateAsync({ id: KABIR.id, reason: 'mistake', note: null }),
    );
    expect(searchRefreshed()).toBe(true);
    cached();
    await act(() => result.current.restore.mutateAsync(KABIR.id));
    expect(searchRefreshed()).toBe(true);
  });
});

describe('useUpdateLead', () => {
  it('sends the read’s updatedAt and says "Lead saved" when the status stays', async () => {
    const { result } = renderHook(() => useUpdateLead(), { wrapper });
    await act(() =>
      result.current.mutateAsync({
        lead: ANAYA,
        fields: { interests: ['clinical', 'peel'] },
      }),
    );
    expect(updateLead).toHaveBeenCalledWith({
      leadId: ANAYA.id,
      fields: { interests: ['clinical', 'peel'] },
      expectedUpdatedAt: ANAYA.updatedAt,
      idempotencyKey: expect.any(String),
    });
    expect(notify.success).toHaveBeenCalledWith('Lead saved');
    expect(notify.undo).not.toHaveBeenCalled();
  });

  it('names a status move — "<name> → <status>" — with no Undo', async () => {
    const { result } = renderHook(() => useUpdateLead(), { wrapper });
    await act(() =>
      result.current.mutateAsync({ lead: ANAYA, fields: { status: 'follow_up' } }),
    );
    expect(notify.success).toHaveBeenCalledWith('Anaya Desai → Follow-up');
    expect(notify.undo).not.toHaveBeenCalled();
  });

  it('takes the caller’s message instead, and runs the caller’s onSuccess', async () => {
    const onSuccess = vi.fn();
    const { result } = renderHook(
      () => useUpdateLead({ successMessage: 'Changes saved', onSuccess }),
      { wrapper },
    );
    await act(() => result.current.mutateAsync({ lead: ANAYA, fields: { notes: 'Hi' } }));
    expect(notify.success).toHaveBeenCalledTimes(1);
    expect(notify.success).toHaveBeenCalledWith('Changes saved');
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('refreshes the lead’s own read once it lands', async () => {
    const { result } = renderHook(
      () => ({ lead: useLead(ANAYA.id), save: useUpdateLead() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.lead.data?.status).toBe('new'));
    await act(() =>
      result.current.save.mutateAsync({ lead: ANAYA, fields: { status: 'contacted' } }),
    );
    await waitFor(() => expect(result.current.lead.data?.status).toBe('contacted'));
  });
});

describe('useClaimLead', () => {
  it('claims with the action’s key: "You now own <name> · <owner> stays involved", no Undo', async () => {
    const { result } = renderHook(() => useClaimLead(), { wrapper });
    await act(() => result.current.mutateAsync({ lead: ANAYA, ownerName: 'Nidhi K.' }));
    expect(claimLead).toHaveBeenCalledWith(ANAYA.id, expect.any(String));
    expect(notify.success).toHaveBeenCalledWith(
      'You now own Anaya Desai · Nidhi K. stays involved',
    );
    expect(notify.undo).not.toHaveBeenCalled();
  });

  it('says only "You now own <name>" when nobody held it', async () => {
    const { result } = renderHook(() => useClaimLead(), { wrapper });
    await act(() => result.current.mutateAsync({ lead: KABIR, ownerName: null }));
    expect(notify.success).toHaveBeenCalledWith('You now own Kabir Mehta');
  });

  it('says the caller’s own words when it brings them', async () => {
    const { result } = renderHook(() => useClaimLead(), { wrapper });
    await act(() =>
      result.current.mutateAsync({
        lead: ANAYA,
        ownerName: 'Nidhi K.',
        message: 'Claimed by Riya Shah',
      }),
    );
    expect(notify.success).toHaveBeenCalledWith('Claimed by Riya Shah');
  });
});

describe('useAssignLead', () => {
  it('sets the owner without a stale check: "<name> is now assigned", no Undo', async () => {
    const { result } = renderHook(() => useAssignLead(), { wrapper });
    await act(() =>
      result.current.mutateAsync({ lead: ANAYA, ownerId: RIYA, ownerName: 'Riya S.' }),
    );
    expect(updateLead).toHaveBeenCalledWith({
      leadId: ANAYA.id,
      fields: { ownerId: RIYA },
      idempotencyKey: expect.any(String),
    });
    expect(stored(ANAYA.id).ownerId).toBe(RIYA);
    expect(notify.success).toHaveBeenCalledWith('Riya S. is now assigned');
    expect(notify.undo).not.toHaveBeenCalled();
  });

  it('says the caller’s own words when it brings them', async () => {
    const { result } = renderHook(() => useAssignLead(), { wrapper });
    await act(() =>
      result.current.mutateAsync({
        lead: ANAYA,
        ownerId: RIYA,
        ownerName: 'Riya S.',
        message: 'Assigned to you',
      }),
    );
    expect(notify.success).toHaveBeenCalledWith('Assigned to you');
  });
});

describe('useReleaseLead', () => {
  it('releases with the action’s key: "Released to the team · anyone can claim", no Undo', async () => {
    const { result } = renderHook(() => useReleaseLead(), { wrapper });
    await act(() => result.current.mutateAsync(POONAM));
    expect(releaseLead).toHaveBeenCalledWith(POONAM.id, expect.any(String));
    expect(stored(POONAM.id).heldUntil).toBeNull();
    expect(notify.success).toHaveBeenCalledWith(
      'Released to the team · anyone can claim',
    );
    expect(notify.undo).not.toHaveBeenCalled();
  });

  it('reads the lead’s tasks and activity again too — a release moves its claim task', async () => {
    const TASKS = [...taskQueryKeys.all, 'list', 'org_test'];
    const MESSAGES = [...messageQueryKeys.all, 'list', 'org_test'];
    client.setQueryData(TASKS, []);
    client.setQueryData(MESSAGES, []);
    const { result } = renderHook(() => useReleaseLead(), { wrapper });
    await act(() => result.current.mutateAsync(POONAM));
    expect(client.getQueryState(TASKS)?.isInvalidated).toBe(true);
    expect(client.getQueryState(MESSAGES)?.isInvalidated).toBe(true);
  });
});

describe('a create and a restore read what a status write reads', () => {
  it('the tasks and the activity a new or restored lead brings are read again', async () => {
    const TASKS = [...taskQueryKeys.all, 'list', 'org_test'];
    const { result } = renderHook(
      () => ({ create: useCreateLead(), restore: useRestoreLead() }),
      { wrapper },
    );
    client.setQueryData(TASKS, []);
    await act(() =>
      result.current.create.mutateAsync({
        person: { contactId: 'con_hetal0000000000000000' },
        fields: NEW_FIELDS,
      }),
    );
    expect(client.getQueryState(TASKS)?.isInvalidated).toBe(true);
    client.setQueryData(TASKS, []);
    await act(() => result.current.restore.mutateAsync(KABIR.id));
    expect(client.getQueryState(TASKS)?.isInvalidated).toBe(true);
  });
});

/** A refusal as clinozy-be sends it: the reason, its words and its `details`. */
function refusal(
  status: number,
  reason: string,
  detail: string,
  details?: Record<string, string | number | null>,
) {
  return new HttpError(detail, status, '/api/v1/app/leads', 'POST', {
    error: { code: 'conflict', reason, detail, ...(details && { details }) },
  });
}

/** The lead's own read beside the write under test, sharing one cache. */
function renderWithLead<T>(useWrite: () => T, id = ANAYA.id) {
  return renderHook(() => ({ lead: useLead(id), write: useWrite() }), { wrapper });
}

describe('useSetLeadInvolved — one person per press (bug 123)', () => {
  it('"+" adds only that person: a colleague who joined meanwhile stays, and no whole list is sent', async () => {
    const { result } = renderWithLead(() => useSetLeadInvolved());
    await waitFor(() => expect(result.current.lead.data?.involvedIds).toEqual([]));
    // A colleague's note puts Nidhi's helper on the lead after this drawer read it.
    patchStored(ANAYA.id, { involvedIds: ['mem_counsellor000000000'] });
    await act(() =>
      result.current.write.mutateAsync({ id: ANAYA.id, memberId: RIYA, involved: true }),
    );
    expect(addLeadInvolved).toHaveBeenCalledWith({
      leadId: ANAYA.id,
      membershipId: RIYA,
      idempotencyKey: expect.any(String),
    });
    expect(updateLead).not.toHaveBeenCalled();
    expect(stored(ANAYA.id).involvedIds).toEqual(['mem_counsellor000000000', RIYA]);
    // Read again after the answer: the drawer shows both.
    await waitFor(() =>
      expect(result.current.lead.data?.involvedIds).toEqual([
        'mem_counsellor000000000',
        RIYA,
      ]),
    );
  });

  it('three quick "+" on a slow line all land, and each shows at once', async () => {
    const { result } = renderWithLead(() => useSetLeadInvolved());
    await waitFor(() => expect(result.current.lead.data).toBeDefined());
    const release = holdWrites();
    const people = ['mem_accountant0000000000', 'mem_therapist00000000000', RIYA];
    let writes: Promise<unknown>[] = [];
    act(() => {
      writes = people.map((memberId) =>
        result.current.write.mutateAsync({ id: ANAYA.id, memberId, involved: true }),
      );
    });
    await waitFor(() => expect(result.current.lead.data?.involvedIds).toEqual(people));
    release();
    await act(() => Promise.all(writes));
    expect(addLeadInvolved).toHaveBeenCalledTimes(3);
    expect([...stored(ANAYA.id).involvedIds].sort()).toEqual([...people].sort());
    await waitFor(() =>
      expect([...(result.current.lead.data?.involvedIds ?? [])].sort()).toEqual(
        [...people].sort(),
      ),
    );
  });

  it('a double click on one "+" sends one add', async () => {
    const { result } = renderHook(() => useSetLeadInvolved(), { wrapper });
    const release = holdWrites();
    const vars = { id: ANAYA.id, memberId: RIYA, involved: true };
    let writes: Promise<unknown>[] = [];
    act(() => {
      writes = [result.current.mutateAsync(vars), result.current.mutateAsync(vars)];
    });
    release();
    await act(() => Promise.all(writes));
    expect(addLeadInvolved).toHaveBeenCalledTimes(1);
  });

  it('"×" takes off only that person', async () => {
    patchStored(ANAYA.id, { involvedIds: [RIYA, 'mem_counsellor000000000'] });
    const { result } = renderWithLead(() => useSetLeadInvolved());
    await waitFor(() => expect(result.current.lead.data?.involvedIds).toHaveLength(2));
    await act(() =>
      result.current.write.mutateAsync({ id: ANAYA.id, memberId: RIYA, involved: false }),
    );
    expect(removeLeadInvolved).toHaveBeenCalledWith({
      leadId: ANAYA.id,
      membershipId: RIYA,
    });
    expect(updateLead).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(result.current.lead.data?.involvedIds).toEqual(['mem_counsellor000000000']),
    );
    for (const toast of [notify.success, notify.undo])
      expect(toast).not.toHaveBeenCalled();
  });

  it('an eleventh person is refused in plain words, and the press is put back', async () => {
    vi.mocked(addLeadInvolved).mockRejectedValueOnce(
      refusal(409, 'lead_involved_full', 'This lead already has 10 people working on it'),
    );
    const { result } = renderWithLead(() => useSetLeadInvolved());
    await waitFor(() => expect(result.current.lead.data).toBeDefined());
    await act(async () => {
      await result.current.write
        .mutateAsync({ id: ANAYA.id, memberId: RIYA, involved: true })
        .catch(() => undefined);
    });
    expect(notify.error).toHaveBeenCalledWith(
      'This lead already has 10 people working on it. Take someone off first.',
    );
    await waitFor(() => expect(result.current.lead.data?.involvedIds).toEqual([]));
  });

  it('a role without lead:update gets the clean permission words', async () => {
    vi.mocked(addLeadInvolved).mockRejectedValueOnce(
      refusal(403, 'missing_permission', 'Missing permission lead:update'),
    );
    const { result } = renderHook(() => useSetLeadInvolved(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ id: ANAYA.id, memberId: RIYA, involved: true })
        .catch(() => undefined);
    });
    expect(notify.error).toHaveBeenCalledWith(
      "You don't have permission to do this. Ask the clinic's owner or an admin.",
    );
  });
});

/** A gate a mocked write waits on: `open()` lets it answer. */
function gate(): { wait: Promise<void>; open: () => void } {
  let open: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

describe('useSetLeadInvolved — presses on one person land in order (bug 123 review)', () => {
  const ACCOUNTANT = 'mem_accountant0000000000';

  /** The writes the server took, in the order it took them. */
  function recordServerOrder(slowAdds: Promise<void>[]): string[] {
    const order: string[] = [];
    vi.mocked(addLeadInvolved).mockImplementation(async ({ leadId, membershipId }) => {
      await slowAdds.shift();
      order.push(`+${membershipId}`);
      const { involvedIds } = stored(leadId);
      return patchStored(leadId, {
        involvedIds: involvedIds.includes(membershipId)
          ? involvedIds
          : [...involvedIds, membershipId],
      });
    });
    vi.mocked(removeLeadInvolved).mockImplementation(async ({ leadId, membershipId }) => {
      order.push(`×${membershipId}`);
      patchStored(leadId, {
        involvedIds: stored(leadId).involvedIds.filter((id) => id !== membershipId),
      });
    });
    return order;
  }

  it('"×" pressed while a slow "+" is on its way is sent after it: the last press wins', async () => {
    const slowAdd = gate();
    const order = recordServerOrder([slowAdd.wait]);
    const { result } = renderWithLead(() => useSetLeadInvolved());
    await waitFor(() => expect(result.current.lead.data).toBeDefined());
    let writes: Promise<unknown>[] = [];
    act(() => {
      writes = [
        result.current.write.mutateAsync({
          id: ANAYA.id,
          memberId: RIYA,
          involved: true,
        }),
        result.current.write.mutateAsync({
          id: ANAYA.id,
          memberId: RIYA,
          involved: false,
        }),
      ];
    });
    // Shown at once as the last press left it, and "×" stays usable while "+" is on its way.
    await waitFor(() => expect(result.current.lead.data?.involvedIds).toEqual([]));
    slowAdd.open();
    await act(() => Promise.all(writes));
    expect(order).toEqual([`+${RIYA}`, `×${RIYA}`]);
    expect(stored(ANAYA.id).involvedIds).toEqual([]);
    await waitFor(() => expect(result.current.lead.data?.involvedIds).toEqual([]));
  });

  it('"+", "×", "+" on a slow line sends all three in order — the third never joins the first', async () => {
    const first = gate();
    const third = gate();
    const order = recordServerOrder([first.wait, third.wait]);
    const { result } = renderWithLead(() => useSetLeadInvolved());
    await waitFor(() => expect(result.current.lead.data).toBeDefined());
    let writes: Promise<unknown>[] = [];
    act(() => {
      writes = [true, false, true].map((involved) =>
        result.current.write.mutateAsync({ id: ANAYA.id, memberId: RIYA, involved }),
      );
    });
    await waitFor(() => expect(result.current.lead.data?.involvedIds).toEqual([RIYA]));
    first.open();
    third.open();
    await act(() => Promise.all(writes));
    expect(order).toEqual([`+${RIYA}`, `×${RIYA}`, `+${RIYA}`]);
    expect(stored(ANAYA.id).involvedIds).toEqual([RIYA]);
    // Each press its own action: the second "+" is not a replay of the first.
    const [firstAdd, secondAdd] = vi.mocked(addLeadInvolved).mock.calls;
    expect(secondAdd?.[0].idempotencyKey).not.toBe(firstAdd?.[0].idempotencyKey);
  });

  it('another person’s press is not held behind it', async () => {
    const slowAdd = gate();
    const order = recordServerOrder([slowAdd.wait]);
    const { result } = renderWithLead(() => useSetLeadInvolved());
    await waitFor(() => expect(result.current.lead.data).toBeDefined());
    let writes: Promise<unknown>[] = [];
    act(() => {
      writes = [
        result.current.write.mutateAsync({
          id: ANAYA.id,
          memberId: RIYA,
          involved: true,
        }),
        result.current.write.mutateAsync({
          id: ANAYA.id,
          memberId: ACCOUNTANT,
          involved: false,
        }),
      ];
    });
    await waitFor(() => expect(order).toEqual([`×${ACCOUNTANT}`]));
    slowAdd.open();
    await act(() => Promise.all(writes));
    expect(order).toEqual([`×${ACCOUNTANT}`, `+${RIYA}`]);
  });

  it('a refused "+" takes back only its own press: a colleague’s "+" still on its way keeps its chip', async () => {
    const refusedAdd = gate();
    const slowAdd = gate();
    vi.mocked(addLeadInvolved).mockImplementation(async ({ leadId, membershipId }) => {
      if (membershipId === RIYA) {
        await refusedAdd.wait;
        throw refusal(409, 'lead_involved_full', 'This lead already has 10 people');
      }
      await slowAdd.wait;
      return patchStored(leadId, {
        involvedIds: [...stored(leadId).involvedIds, membershipId],
      });
    });
    const { result } = renderWithLead(() => useSetLeadInvolved());
    await waitFor(() => expect(result.current.lead.data).toBeDefined());
    let writes: Promise<unknown>[] = [];
    act(() => {
      writes = [RIYA, ACCOUNTANT].map((memberId) =>
        result.current.write
          .mutateAsync({ id: ANAYA.id, memberId, involved: true })
          .catch(() => undefined),
      );
    });
    await waitFor(() =>
      expect(result.current.lead.data?.involvedIds).toEqual([RIYA, ACCOUNTANT]),
    );
    refusedAdd.open();
    await act(() => writes[0] ?? Promise.resolve());
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(result.current.lead.data?.involvedIds).toEqual([ACCOUNTANT]);
    slowAdd.open();
    await act(() => Promise.all(writes));
    await waitFor(() =>
      expect(result.current.lead.data?.involvedIds).toEqual([ACCOUNTANT]),
    );
  });

  it('a "+" whose answer was lost is not replayed later: "+" after a "×" is a new action with a new key', async () => {
    // The first add lands on the server, but its answer never arrives.
    vi.mocked(addLeadInvolved).mockImplementationOnce(
      async ({ leadId, membershipId }) => {
        patchStored(leadId, { involvedIds: [membershipId] });
        throw new Error('connection dropped');
      },
    );
    const { result } = renderWithLead(() => useSetLeadInvolved());
    await waitFor(() => expect(result.current.lead.data).toBeDefined());
    const press = (involved: boolean) =>
      act(async () => {
        await result.current.write
          .mutateAsync({ id: ANAYA.id, memberId: RIYA, involved })
          .catch(() => undefined);
      });
    await press(true);
    await press(false);
    await press(true);
    const [lost, again] = vi.mocked(addLeadInvolved).mock.calls;
    expect(again?.[0].idempotencyKey).toEqual(expect.any(String));
    expect(again?.[0].idempotencyKey).not.toBe(lost?.[0].idempotencyKey);
    expect(stored(ANAYA.id).involvedIds).toEqual([RIYA]);
  });
});

describe('useClaimLead — a refused claim (bug 175)', () => {
  const HELD = {
    lead_id: KABIR.id,
    owner_membership_id: NIDHI,
    owner_name: 'Nidhi Kapoor',
    held_until: '2027-01-04T16:21:37.409Z',
  };

  it('names the holder and the end of the hold in the clinic’s clock — no ISO time, no id', async () => {
    vi.mocked(claimLead).mockRejectedValueOnce(
      refusal(409, 'lead_held', 'Nidhi Kapoor holds this lead', HELD),
    );
    const { result } = renderHook(() => useClaimLead(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ lead: KABIR, ownerName: null })
        .catch(() => undefined);
    });
    const message = String(vi.mocked(notify.error).mock.calls[0]?.[0]);
    expect(message).toMatch(
      /^Nidhi Kapoor holds this lead until .+, .+\. Try again after that\.$/,
    );
    expect(message).toMatch(/\d{1,2}:\d{2}/);
    expect(message).not.toMatch(/2027-01-04|T16|lead_|mem_/);
  });

  it('reads the leads and the tasks again at once, so the row shows the new owner and no Claim', async () => {
    const { result } = renderWithList(() => useClaimLead());
    await waitFor(() =>
      expect(namesOf(result.current.list.rows)).toContain('Kabir Mehta'),
    );
    // A colleague claimed it meanwhile.
    patchStored(KABIR.id, { ownerId: NIDHI });
    vi.mocked(claimLead).mockRejectedValueOnce(
      refusal(409, 'lead_held', 'Nidhi Kapoor holds this lead', HELD),
    );
    const TASKS = [...taskQueryKeys.all, 'org_test', 'list'];
    client.setQueryData(TASKS, []);
    await act(async () => {
      await result.current.write
        .mutateAsync({ lead: KABIR, ownerName: null })
        .catch(() => undefined);
    });
    expect(client.getQueryState(TASKS)?.isInvalidated).toBe(true);
    await waitFor(() =>
      expect(result.current.list.rows.find((row) => row.id === KABIR.id)?.ownerId).toBe(
        NIDHI,
      ),
    );
  });

  it('a closed lead is refused as closed, and read again', async () => {
    vi.mocked(claimLead).mockRejectedValueOnce(
      refusal(409, 'lead_closed', 'This lead is closed'),
    );
    const { result } = renderWithList(() => useClaimLead());
    await waitFor(() => expect(result.current.list.rows.length).toBeGreaterThan(0));
    const reads = vi.mocked(listLeads).mock.calls.length;
    await act(async () => {
      await result.current.write
        .mutateAsync({ lead: KABIR, ownerName: null })
        .catch(() => undefined);
    });
    expect(notify.error).toHaveBeenCalledWith(
      'This lead is closed, so it can’t be claimed. It now shows where it stands.',
    );
    await waitFor(() =>
      expect(vi.mocked(listLeads).mock.calls.length).toBeGreaterThan(reads),
    );
  });
});

describe('useMoveLead — Reopen refused for a newer open lead (bug 175)', () => {
  it('names the open lead only by its number and offers to open it', async () => {
    vi.mocked(updateLead).mockRejectedValueOnce(
      refusal(409, 'lead_open_exists', 'Anaya Desai already has an open lead, #25', {
        lead_id: 'lead_open000000000000000',
        lead_number: 25,
      }),
    );
    const { result } = renderHook(() => useMoveLead(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ lead: { ...ANAYA, status: 'lost' }, status: 'follow_up' })
        .catch(() => undefined);
    });
    const [message, options] = vi.mocked(notify.error).mock.calls[0] ?? [];
    // The words name the lead; the button carries the action.
    expect(message).toBe('This person already has an open lead, #25.');
    expect(options?.action?.label).toBe('Open #25');
    options?.action?.onClick();
    expect(routerDouble.navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/organization/$organizationSlug/leads/$leadId',
        params: { organizationSlug: 'acme', leadId: 'lead_open000000000000000' },
      }),
    );
  });
  it('an older server with no details: the server’s own words and no "Open" button', async () => {
    vi.mocked(updateLead).mockRejectedValueOnce(
      refusal(409, 'lead_open_exists', 'Anaya Desai already has an open lead'),
    );
    const { result } = renderHook(() => useMoveLead(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ lead: { ...ANAYA, status: 'lost' }, status: 'follow_up' })
        .catch(() => undefined);
    });
    const [message, options] = vi.mocked(notify.error).mock.calls[0] ?? [];
    expect(message).toBe('Anaya Desai already has an open lead');
    expect(options?.action).toBeUndefined();
  });

  it('a number without the lead’s id names it, with no button', async () => {
    vi.mocked(updateLead).mockRejectedValueOnce(
      refusal(409, 'lead_open_exists', 'Anaya Desai already has an open lead, #25', {
        lead_number: 25,
      }),
    );
    const { result } = renderHook(() => useMoveLead(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ lead: { ...ANAYA, status: 'lost' }, status: 'follow_up' })
        .catch(() => undefined);
    });
    const [message, options] = vi.mocked(notify.error).mock.calls[0] ?? [];
    expect(options?.action).toBeUndefined();
    // Without a button the words never ask to open it.
    expect(message).toBe(
      'This person already has an open lead, #25. Carry on in that lead instead.',
    );
  });

  it('the lead’s id without its number still opens it: "Open"', async () => {
    vi.mocked(updateLead).mockRejectedValueOnce(
      refusal(409, 'lead_open_exists', 'Anaya Desai already has an open lead', {
        lead_id: 'lead_open000000000000000',
      }),
    );
    const { result } = renderHook(() => useMoveLead(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ lead: { ...ANAYA, status: 'lost' }, status: 'follow_up' })
        .catch(() => undefined);
    });
    const [message, options] = vi.mocked(notify.error).mock.calls[0] ?? [];
    expect(message).toBe('Anaya Desai already has an open lead');
    expect(options?.action?.label).toBe('Open');
    options?.action?.onClick();
    expect(routerDouble.navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { organizationSlug: 'acme', leadId: 'lead_open000000000000000' },
      }),
    );
  });
});

describe('openLeadRefusalNotice — one way to the open lead (bug 175 review)', () => {
  it('needs the lead’s id; the number only names it', () => {
    const open = vi.fn();
    const named = openLeadRefusalNotice(
      refusal(409, 'lead_open_exists', 'x', { lead_id: 'lead_a', lead_number: 48 }),
      open,
    );
    expect(named?.message).toBe('This person already has an open lead, #48.');
    expect(named?.action?.label).toBe('Open #48');
    named?.action?.onClick();
    expect(open).toHaveBeenCalledWith('lead_a');
    expect(
      openLeadRefusalNotice(
        refusal(409, 'lead_open_exists', 'x', { lead_number: 48 }),
        open,
      ),
    ).toBeUndefined();
    expect(
      openLeadRefusalNotice(refusal(409, 'lead_held', 'x', { lead_id: 'lead_a' }), open),
    ).toBeUndefined();
  });
});

describe('Arabic lead refusals (bug 175 review)', () => {
  it('name the holder without a gendered verb, and ask politely', () => {
    const {
      leadHeld,
      leadHeldBy,
      leadOpenExists,
      leadOpenExists_brief: leadOpenExistsBrief,
      leadTeamFull,
    } = arErrors.api.reasons;
    expect(leadHeld).toContain('محجوز لدى {{owner}} حتى {{date}}، {{time}}');
    expect(leadHeldBy).toContain('محجوز لدى {{owner}}');
    for (const text of [
      leadHeld,
      leadHeldBy,
      leadOpenExists,
      leadOpenExistsBrief,
      leadTeamFull,
    ]) {
      // No verb aimed at a man or a woman: no "he holds", no bare "try" / "open it" / "remove".
      expect(text).not.toMatch(/\{\{owner\}\} [يت]حجز|(^|\s)(حاول|افتحه|أزل)(\s|\.|$)/);
    }
  });
});

describe('A note, then a status change with no reload (L-e)', () => {
  it('the move waits for the lead the note refreshed and sends its fresh updated_at — no record_changed', async () => {
    const { result } = renderWithLead(() => useMoveLead());
    await waitFor(() => expect(result.current.lead.data).toBeDefined());
    const seen = result.current.lead.data as LeadRecord;
    // The note lands: the server puts its writer on the team and moves the lead's updated_at;
    // the composer reads the leads again (`MESSAGE_SIDE_EFFECT_KEYS`) — on a slow line.
    const fresh = patchStored(ANAYA.id, { involvedIds: [RIYA] });
    let answer: () => void = () => undefined;
    vi.mocked(fetchLead).mockImplementationOnce(
      (id) =>
        new Promise((resolve) => {
          answer = () => resolve(stored(id));
        }),
    );
    void client.invalidateQueries({ queryKey: ['app', 'leads'] });
    let move: Promise<unknown> = Promise.resolve();
    act(() => {
      move = result.current.write.mutateAsync({ lead: seen, status: 'contacted' });
    });
    answer();
    await act(() => move);
    expect(updateLead).toHaveBeenCalledWith(
      expect.objectContaining({ expectedUpdatedAt: fresh.updatedAt }),
    );
  });

  it('a status changed meanwhile by someone else still sends the old stamp — the server refuses it', async () => {
    const { result } = renderWithLead(() => useMoveLead());
    await waitFor(() => expect(result.current.lead.data).toBeDefined());
    const seen = result.current.lead.data as LeadRecord;
    patchStored(ANAYA.id, { status: 'lost' });
    let answer: () => void = () => undefined;
    vi.mocked(fetchLead).mockImplementationOnce(
      (id) =>
        new Promise((resolve) => {
          answer = () => resolve(stored(id));
        }),
    );
    void client.invalidateQueries({ queryKey: ['app', 'leads'] });
    let move: Promise<unknown> = Promise.resolve();
    act(() => {
      move = result.current.write.mutateAsync({ lead: seen, status: 'contacted' });
    });
    answer();
    await act(() => move);
    expect(updateLead).toHaveBeenCalledWith(
      expect.objectContaining({ expectedUpdatedAt: seen.updatedAt }),
    );
  });
  it('a colleague’s follow-up time change, read in meanwhile, still gets record_changed', async () => {
    const { result } = renderWithLead(() => useMoveLead());
    await waitFor(() => expect(result.current.lead.data).toBeDefined());
    const seen = result.current.lead.data as LeadRecord;
    patchStored(ANAYA.id, { followUpAt: '2026-10-09T05:30:00.000Z' });
    vi.mocked(updateLead).mockImplementationOnce(
      async ({ leadId, expectedUpdatedAt }) => {
        if (expectedUpdatedAt !== stored(leadId).updatedAt) {
          throw refusal(409, 'record_changed', 'Someone saved this lead meanwhile');
        }
        return stored(leadId);
      },
    );
    void client.invalidateQueries({ queryKey: ['app', 'leads'] });
    await act(async () => {
      await result.current.write
        .mutateAsync({ lead: seen, status: 'contacted' })
        .catch(() => undefined);
    });
    expect(updateLead).toHaveBeenCalledWith(
      expect.objectContaining({ expectedUpdatedAt: seen.updatedAt }),
    );
    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(stored(ANAYA.id).status).toBe('new');
  });

  it('a cached read that is neither on its way nor marked old never refreshes the stamp', async () => {
    const { result } = renderWithLead(() => useMoveLead());
    await waitFor(() => expect(result.current.lead.data).toBeDefined());
    const seen = result.current.lead.data as LeadRecord;
    // A newer copy sits in the cache (a colleague's notes) without this move having read it.
    client.setQueryData(leadQueryKeys.detail('org_test', ANAYA.id), {
      ...seen,
      notes: 'Colleague’s note',
      updatedAt: '2026-10-04T04:30:00.000Z',
    });
    await act(() =>
      result.current.write.mutateAsync({ lead: seen, status: 'contacted' }),
    );
    expect(updateLead).toHaveBeenCalledWith(
      expect.objectContaining({ expectedUpdatedAt: seen.updatedAt }),
    );
  });
});

describe('useDeleteLead', () => {
  it('drops the row from the list at once, sends the reason, and raises no toast of its own', async () => {
    const { result } = renderWithList(() => useDeleteLead());
    await waitFor(() => expect(result.current.list.isPending).toBe(false));
    const release = holdWrites();

    let landed: Promise<unknown> = Promise.resolve();
    act(() => {
      landed = result.current.write.mutateAsync({
        id: KABIR.id,
        reason: 'other',
        note: 'Spam number',
      });
    });
    await waitFor(() =>
      expect(namesOf(result.current.list.rows)).toEqual(['Anaya Desai']),
    );

    release();
    await act(() => landed);
    expect(deleteLead).toHaveBeenCalledWith({
      leadId: KABIR.id,
      reason: 'other',
      note: 'Spam number',
    });
    await waitFor(() => expect(result.current.list.isFetching).toBe(false));
    expect(namesOf(result.current.list.rows)).not.toContain('Kabir Mehta');
    expect(notify.success).not.toHaveBeenCalled();
  });

  it('puts the row back and says why when the delete fails', async () => {
    vi.mocked(deleteLead).mockRejectedValueOnce(new Error('connection dropped'));
    const { result } = renderWithList(() => useDeleteLead());
    await waitFor(() => expect(result.current.list.isPending).toBe(false));

    await act(async () => {
      await result.current.write
        .mutateAsync({ id: KABIR.id, reason: 'duplicate', note: null })
        .catch(() => undefined);
    });

    expect(namesOf(result.current.list.rows)).toEqual(['Anaya Desai', 'Kabir Mehta']);
    expect(notify.error).toHaveBeenCalledTimes(1);
  });

  it('leaves the lead’s own read alone — it would answer 404 while its drawer closes', async () => {
    const { result } = renderHook(
      () => ({ lead: useLead(KABIR.id), remove: useDeleteLead() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.lead.isSuccess).toBe(true));
    await act(() =>
      result.current.remove.mutateAsync({ id: KABIR.id, reason: 'mistake', note: null }),
    );
    const detail = leadQueryKeys.detail('org_test', KABIR.id);
    expect(client.getQueryState(detail)?.isInvalidated).toBe(false);
    expect(fetchLead).toHaveBeenCalledTimes(1);
  });
});

describe('useRestoreLead', () => {
  it('brings a removed lead back with the action’s key, silently', async () => {
    Object.assign(server, { leads: [ANAYA, POONAM], pageSize: 3 });
    const { result } = renderWithList(() => useRestoreLead());
    await waitFor(() => expect(result.current.list.isPending).toBe(false));
    expect(namesOf(result.current.list.rows)).not.toContain('Kabir Mehta');

    await act(() => result.current.write.mutateAsync(KABIR.id));

    expect(restoreLead).toHaveBeenCalledWith(KABIR.id, expect.any(String));
    await waitFor(() =>
      expect(namesOf(result.current.list.rows)).toContain('Kabir Mehta'),
    );
    expect(notify.success).not.toHaveBeenCalled();
  });
});
