import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { commandSearchQueryKeys } from '@/shared/api/app/command-search-api.ts';
import type * as ContactsApiModule from '@/shared/api/app/contacts-api.ts';
import {
  createContact,
  fetchContact,
  fetchRecentContacts,
  searchContacts,
  updateContact,
} from '@/shared/api/app/contacts-api.ts';
import type { Contact, ContactFields } from '@/shared/api/app/contacts-contracts.ts';
import { leadQueryKeys } from '@/shared/api/app/leads-api.ts';
import type * as NotifyModule from '@/shared/notify/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { EMPTY_CONTACT_PROFILE } from '@/tests/utils/contact-doubles.ts';

import {
  useChatContact,
  useContact,
  useContactSearch,
  useCreateContact,
  useRecentContacts,
  useUpdateContact,
} from './useContacts.ts';

vi.mock('@/shared/api/app/contacts-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof ContactsApiModule>()),
  fetchContact: vi.fn(),
  fetchRecentContacts: vi.fn(),
  searchContacts: vi.fn(),
  createContact: vi.fn(),
  updateContact: vi.fn(),
}));
vi.mock('@/shared/notify/index.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof NotifyModule>()),
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), undo: vi.fn() },
}));

/** Anaya Desai, as `GET /app/contacts/:contact_id` reads her. */
const ANAYA: Contact = {
  ...EMPTY_CONTACT_PROFILE,
  id: 'con_anaya0000000000000000',
  contactNumber: 10234,
  firstName: 'Anaya',
  lastName: 'Desai',
  name: 'Anaya Desai',
  primaryPhone: '+919879521034',
  email: null,
  instagramHandles: [],
  defaultChannel: 'whatsapp',
  preferenceTags: [],
  patientId: null,
  openLeadId: 'lead_anaya0000000000000000',
  lastActivityAt: '2026-10-02T04:30:00.000Z',
  lastReceivedAt: null,
  isAwaitingReply: false,
  updatedAt: '2026-10-02T04:30:00.000Z',
  phones: [{ phone: '+919879521034', isPrimary: true, isOnWhatsapp: true }],
};

/** The editor's fields for her, renamed. */
const EDITED: ContactFields = {
  firstName: 'Anaya',
  lastName: 'Desai Kapoor',
  phones: [{ phone: '+919879521034', isOnWhatsapp: true }],
  instagramHandles: ['anaya.dk'],
  defaultChannel: 'instagram',
  preferenceTags: ['evenings'],
};

/** A person the search did not find, as the appointment form creates them. */
const MEERA_FIELDS: ContactFields = {
  firstName: 'Meera',
  lastName: 'Joshi',
  phones: [{ phone: '+919825011241', isOnWhatsapp: true }],
  instagramHandles: [],
  defaultChannel: 'whatsapp',
  preferenceTags: [],
};

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Let more than the search's 250ms debounce pass. */
const pastDebounce = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 400)));

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  signInTestMember();
  for (const fn of Object.values(notify)) vi.mocked(fn).mockReset();
  vi.mocked(fetchContact).mockResolvedValue(ANAYA);
  vi.mocked(searchContacts).mockImplementation(async (typed) =>
    'anaya desai 9879521034'.includes(typed.toLowerCase().replaceAll(' ', ''))
      ? [ANAYA]
      : [],
  );
  vi.mocked(createContact).mockImplementation(async ({ fields }) => ({
    ...ANAYA,
    id: 'con_meera0000000000000000',
    contactNumber: 10301,
    firstName: fields.firstName,
    lastName: fields.lastName,
    name: `${fields.firstName} ${fields.lastName}`,
    openLeadId: null,
  }));
  vi.mocked(updateContact).mockImplementation(async ({ fields }) => ({
    ...ANAYA,
    lastName: fields.lastName,
    name: `${fields.firstName} ${fields.lastName}`,
    updatedAt: '2026-10-03T04:30:00.000Z',
  }));
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.resetAllMocks();
  useOrganizationStore.getState().clearOrganization();
  useAuthStore.setState({ user: null });
});

describe('useContact', () => {
  it('reads one person with every number, and stays idle without an id', async () => {
    const { result } = renderHook(() => useContact(ANAYA.id), { wrapper });
    await waitFor(() => expect(result.current.data?.phones).toHaveLength(1));
    expect(fetchContact).toHaveBeenCalledWith(ANAYA.id);

    const idle = renderHook(() => useContact(undefined), { wrapper });
    expect(idle.result.current.fetchStatus).toBe('idle');
    expect(fetchContact).toHaveBeenCalledTimes(1);
  });
});

describe('useContactSearch', () => {
  it('asks nothing under 3 letters or 4 digits', async () => {
    const { result } = renderHook(() => useContactSearch(' an '), { wrapper });
    await pastDebounce();
    expect(result.current).toEqual({
      hits: [],
      noMatch: false,
      searching: false,
      answer: 'idle',
    });
    expect(searchContacts).not.toHaveBeenCalled();
  });

  it('asks once typing pauses, for what was typed last', async () => {
    const { result, rerender } = renderHook(({ query }) => useContactSearch(query), {
      wrapper,
      initialProps: { query: '' },
    });
    rerender({ query: 'ana' });
    rerender({ query: 'anay' });
    rerender({ query: ' anaya ' });
    expect(searchContacts).not.toHaveBeenCalled();

    await waitFor(() => expect(result.current.hits).toEqual([ANAYA]));
    expect(searchContacts).toHaveBeenCalledTimes(1);
    expect(searchContacts).toHaveBeenCalledWith('anaya', 'everyone');
    expect(result.current.noMatch).toBe(false);
  });

  it('searches from 4 digits of a number', async () => {
    const { result } = renderHook(() => useContactSearch('9879'), { wrapper });
    await waitFor(() => expect(result.current.hits).toEqual([ANAYA]));
    expect(searchContacts).toHaveBeenCalledWith('9879', 'everyone');
  });

  it('keeps the last answer up while the next loads, then says nobody matches', async () => {
    const { result, rerender } = renderHook(({ query }) => useContactSearch(query), {
      wrapper,
      initialProps: { query: 'anaya' },
    });
    await waitFor(() => expect(result.current.hits).toEqual([ANAYA]));

    rerender({ query: 'zzqx' });
    expect(result.current).toEqual({
      hits: [ANAYA],
      noMatch: false,
      searching: true,
      answer: 'waiting',
    });

    await waitFor(() => expect(result.current.noMatch).toBe(true));
    expect(result.current.hits).toEqual([]);
    expect(result.current.searching).toBe(false);
  });

  it('clears the hits at once when the query drops under the threshold', async () => {
    const { result, rerender } = renderHook(({ query }) => useContactSearch(query), {
      wrapper,
      initialProps: { query: 'anaya' },
    });
    await waitFor(() => expect(result.current.hits).toEqual([ANAYA]));
    rerender({ query: 'an' });
    expect(result.current).toEqual({
      hits: [],
      noMatch: false,
      searching: false,
      answer: 'idle',
    });
  });

  it('searches only patients for the patients scope, under their own key', async () => {
    const { result } = renderHook(() => useContactSearch('anaya', 'patients'), {
      wrapper,
    });
    await waitFor(() => expect(result.current.hits).toEqual([ANAYA]));
    expect(searchContacts).toHaveBeenCalledWith('anaya', 'patients');
  });

  it('says it is searching from the keystroke until the answer is in', async () => {
    const { result } = renderHook(() => useContactSearch('anaya'), { wrapper });
    expect(result.current.searching).toBe(true);
    await waitFor(() => expect(result.current.hits).toEqual([ANAYA]));
    expect(result.current.searching).toBe(false);
  });
});

describe('useRecentContacts', () => {
  it('reads the people last in touch, loading until they are in', async () => {
    vi.mocked(fetchRecentContacts).mockResolvedValue([ANAYA]);
    const { result } = renderHook(() => useRecentContacts(true), { wrapper });
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.people).toEqual([ANAYA]));
    expect(result.current.loading).toBe(false);
  });

  it('reads only patients for the patients scope', async () => {
    vi.mocked(fetchRecentContacts).mockResolvedValue([ANAYA]);
    const { result } = renderHook(() => useRecentContacts(true, 'patients'), { wrapper });
    await waitFor(() => expect(result.current.people).toEqual([ANAYA]));
    expect(fetchRecentContacts).toHaveBeenCalledWith('patients');
  });

  it('stays idle while off', async () => {
    const { result } = renderHook(() => useRecentContacts(false), { wrapper });
    await pastDebounce();
    expect(result.current).toEqual({ people: [], loading: false });
    expect(fetchRecentContacts).not.toHaveBeenCalled();
  });

  it('fails quietly — nobody, no toast', async () => {
    vi.mocked(fetchRecentContacts).mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useRecentContacts(true), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.people).toEqual([]);
    expect(notify.error).not.toHaveBeenCalled();
  });
});

describe('useCreateContact', () => {
  it('creates a person with the action’s key, silently — the booking’s toast says it', async () => {
    const { result } = renderHook(() => useCreateContact(), { wrapper });
    const created = await act(() => result.current.mutateAsync(MEERA_FIELDS));
    expect(createContact).toHaveBeenCalledWith({
      fields: MEERA_FIELDS,
      idempotencyKey: expect.any(String),
    });
    expect(created).toMatchObject({
      id: 'con_meera0000000000000000',
      name: 'Meera Joshi',
    });
    expect(notify.success).not.toHaveBeenCalled();
  });

  it('refreshes the contact reads once the person exists', async () => {
    const { result } = renderHook(
      () => ({ contact: useContact(ANAYA.id), create: useCreateContact() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.contact.isSuccess).toBe(true));

    await act(() => result.current.create.mutateAsync(MEERA_FIELDS));

    await waitFor(() => expect(fetchContact).toHaveBeenCalledTimes(2));
  });

  it('a person added in New appointment is found at ⌘K’s next search (bug 172)', async () => {
    const search = commandSearchQueryKeys.search('org_test', 'meera');
    client.setQueryData(search, { organizationId: 'org_test', query: 'meera' });
    const { result } = renderHook(() => useCreateContact(), { wrapper });

    await act(() => result.current.mutateAsync(MEERA_FIELDS));

    expect(client.getQueryState(search)?.isInvalidated).toBe(true);
  });

  it('says why a create was refused — the number is someone else’s', async () => {
    vi.mocked(createContact).mockRejectedValueOnce(new Error('contact_phone_exists'));
    const { result } = renderHook(() => useCreateContact(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(MEERA_FIELDS).catch(() => undefined);
    });
    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(notify.success).not.toHaveBeenCalled();
  });
});

describe('useUpdateContact', () => {
  it('saves with the read’s updatedAt and the action’s key, silently', async () => {
    const { result } = renderHook(() => useUpdateContact(), { wrapper });
    const saved = await act(() =>
      result.current.mutateAsync({ contact: ANAYA, fields: EDITED }),
    );
    expect(updateContact).toHaveBeenCalledWith({
      contactId: ANAYA.id,
      fields: EDITED,
      expectedUpdatedAt: ANAYA.updatedAt,
      idempotencyKey: expect.any(String),
    });
    expect(saved.name).toBe('Anaya Desai Kapoor');
    expect(notify.success).not.toHaveBeenCalled();
  });

  it('refreshes the person and the leads that show them', async () => {
    const { result } = renderHook(
      () => ({ contact: useContact(ANAYA.id), save: useUpdateContact() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.contact.isSuccess).toBe(true));
    const leads = leadQueryKeys.lists('org_test');
    client.setQueryData(leads, { pages: [], pageParams: [] });

    await act(() => result.current.save.mutateAsync({ contact: ANAYA, fields: EDITED }));

    await waitFor(() => expect(fetchContact).toHaveBeenCalledTimes(2));
    expect(client.getQueryState(leads)?.isInvalidated).toBe(true);
  });

  it('takes the caller’s message and says why a save was refused', async () => {
    const { result } = renderHook(
      () => useUpdateContact({ successMessage: 'Contact updated · applies everywhere' }),
      { wrapper },
    );
    await act(() => result.current.mutateAsync({ contact: ANAYA, fields: EDITED }));
    expect(notify.success).toHaveBeenCalledWith('Contact updated · applies everywhere');

    vi.mocked(updateContact).mockRejectedValueOnce(new Error('connection dropped'));
    await act(async () => {
      await result.current
        .mutateAsync({ contact: ANAYA, fields: { ...EDITED, lastName: null } })
        .catch(() => undefined);
    });
    expect(notify.error).toHaveBeenCalledTimes(1);
  });
});

describe('useChatContact', () => {
  beforeEach(() => useOrganizationStore.getState().setPermissions(['contact:read']));

  const offWhatsApp: Contact = {
    ...ANAYA,
    phones: [{ phone: '+919879521034', isPrimary: true, isOnWhatsapp: false }],
  };

  it('22-c: asks nothing, and waits for nothing, without contact:read', () => {
    useOrganizationStore.getState().setPermissions([]);
    const { result } = renderHook(() => useChatContact(ANAYA.id), { wrapper });
    expect(result.current).toEqual({
      contact: undefined,
      isPending: false,
      isOffWhatsApp: false,
    });
    expect(fetchContact).not.toHaveBeenCalled();
  });

  it('22-a: is unknown again while a failed read is asked again', async () => {
    vi.mocked(fetchContact).mockRejectedValueOnce(new Error('offline'));
    const first = renderHook(() => useChatContact(ANAYA.id), { wrapper });
    expect(first.result.current.isPending).toBe(true);
    await waitFor(() => expect(first.result.current.isPending).toBe(false));
    first.unmount();

    const answer = Promise.withResolvers<Contact>();
    vi.mocked(fetchContact).mockReturnValueOnce(answer.promise);
    const again = renderHook(() => useChatContact(ANAYA.id), { wrapper });
    expect(again.result.current.isPending).toBe(true);
    await act(async () => answer.resolve(offWhatsApp));
    await waitFor(() => expect(again.result.current.isOffWhatsApp).toBe(true));
    expect(again.result.current.isPending).toBe(false);
  });

  it('22-c: holds nothing again while the minute’s read after a failed one runs', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(fetchContact).mockRejectedValueOnce(new Error('refused'));
      const { result } = renderHook(() => useChatContact(ANAYA.id), { wrapper });
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(result.current.isPending).toBe(false);
      vi.mocked(fetchContact).mockReturnValue(new Promise(() => {}));
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(fetchContact).toHaveBeenCalledTimes(2);
      expect(result.current.isPending).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('22-d: hears within a minute that a colleague took the number off WhatsApp', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(fetchContact).mockResolvedValueOnce(ANAYA).mockResolvedValue(offWhatsApp);
      const { result } = renderHook(() => useChatContact(ANAYA.id), { wrapper });
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(result.current.isOffWhatsApp).toBe(false);
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(result.current.isOffWhatsApp).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
