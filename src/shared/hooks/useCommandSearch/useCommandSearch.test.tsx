import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as CommandSearchApiModule from '@/shared/api/app/command-search-api.ts';
import type {
  CommandSearchPeople,
  CommandSearchPerson,
} from '@/shared/api/app/command-search-contracts.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { useCommandSearch } from './useCommandSearch.ts';

/** A person the contacts search knows. */
const person = (
  name: string,
  contactNumber: number,
  patientId: string | null = null,
): CommandSearchPerson => ({
  id: `con_${name
    .toLowerCase()
    .replaceAll(/[^a-z]/g, '')
    .padEnd(21, '0')}`,
  name,
  contactNumber,
  phone: '+919825044120',
  patientId,
  patientNumber: null,
  openLeadId: null,
});

/** The people on the server — a colleague may add one meanwhile. */
const server = vi.hoisted(() => ({
  people: [] as CommandSearchPerson[],
  /** Holds the answer to a query until the test lets it go; none answers at once. */
  hold: null as ((query: string) => Promise<void>) | null,
}));
const PEOPLE = [
  person('Dharti Galani', 1, 'pat_dharti0000000000000000'),
  person('Drashtik Baldha', 2),
  person('Rhea Shah', 3),
];

const { searchSpy, peopleAsked } = vi.hoisted(() => ({
  searchSpy: vi.fn<(query: string) => void>(),
  peopleAsked: vi.fn<(people: CommandSearchPeople | undefined) => void>(),
}));

// `GET /app/contacts?q=` as a name match; the minimum is the real module's.
vi.mock('@/shared/api/app/command-search-api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof CommandSearchApiModule>();
  return {
    ...actual,
    searchAppCommands: async (
      query: string,
      { people }: { people?: CommandSearchPeople } = {},
    ) => {
      searchSpy(query);
      peopleAsked(people);
      const q = query.trim().toLowerCase();
      // What the server has when the question is asked — not when the answer lands.
      const known = [...server.people];
      await server.hold?.(query);
      return {
        people: known.filter(
          ({ name, patientId, openLeadId }) =>
            (people !== 'patients' || patientId !== null) &&
            (people !== 'leads' || openLeadId !== null) &&
            name
              .toLowerCase()
              .split(' ')
              .some((part) => part.startsWith(q)),
        ),
        hasMore: false,
      };
    },
  };
});

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function renderSearch(
  initial: string,
  enabled = true,
  people: CommandSearchPeople = 'everyone',
) {
  return renderHook(
    ({ query, on, kind }: { query: string; on: boolean; kind: CommandSearchPeople }) =>
      useCommandSearch(query, { enabled: on, people: kind }),
    { wrapper, initialProps: { query: initial, on: enabled, kind: people } },
  );
}

const names = (data: ReturnType<typeof useCommandSearch>['data']) =>
  data?.people.map((hit) => hit.name) ?? [];

beforeEach(() => {
  // The app's own default: an answer stays fresh for five minutes unless a read says otherwise.
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 5 * 60 * 1000 } },
  });
  searchSpy.mockClear();
  peopleAsked.mockClear();
  server.people = [...PEOPLE];
  server.hold = null;
});
afterEach(() => {
  client.clear();
});

describe('useCommandSearch — one clinic at a time (bug 71)', () => {
  afterEach(() => act(() => useOrganizationStore.setState({ organizationId: null })));

  it('asks again after a change of clinic, and shows nothing of the clinic left', async () => {
    useOrganizationStore.setState({ organizationId: 'org_first' });
    const { result } = renderSearch('dha');
    await waitFor(() => expect(names(result.current.data)).toEqual(['Dharti Galani']));

    act(() => useOrganizationStore.setState({ organizationId: 'org_second' }));
    expect(result.current.data).toBeUndefined();
    expect(result.current.isSearching).toBe(true);
    await waitFor(() => expect(result.current.isSearching).toBe(false));
    expect(searchSpy).toHaveBeenCalledTimes(2);
  });
});

describe('useCommandSearch', () => {
  it('waits out the debounce, then answers the query as typed', async () => {
    const { result, rerender } = renderSearch('');
    rerender({ query: 'dha', on: true, kind: 'everyone' });

    expect(result.current.isSearching).toBe(true);
    expect(result.current.data).toBeUndefined();
    expect(searchSpy).not.toHaveBeenCalled();

    await waitFor(() => expect(result.current.isSearching).toBe(false));
    expect(searchSpy).toHaveBeenCalledExactlyOnceWith('dha');
    expect(names(result.current.data)).toContain('Dharti Galani');
  });

  it('searches nothing the contacts search would refuse — two letters, three digits', async () => {
    for (const query of ['dh', '982']) {
      const { result, unmount } = renderSearch(query);
      expect(result.current).toEqual({
        data: undefined,
        isSearching: false,
        answer: 'idle',
      });
      unmount();
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(searchSpy).not.toHaveBeenCalled();
  });

  it('searches a whole contact number however short', async () => {
    const { result } = renderSearch('C-12');
    await waitFor(() => expect(result.current.isSearching).toBe(false));
    expect(searchSpy).toHaveBeenCalledExactlyOnceWith('C-12');
  });

  it('searches nothing while disabled (the member can open nobody)', async () => {
    const { result } = renderSearch('dha', false);

    expect(result.current).toEqual({
      data: undefined,
      isSearching: false,
      answer: 'idle',
    });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(searchSpy).not.toHaveBeenCalled();
  });

  it('keeps a related answer up while the next one loads', async () => {
    const { result, rerender } = renderSearch('dha');
    await waitFor(() => expect(result.current.isSearching).toBe(false));
    const first = names(result.current.data);

    rerender({ query: 'dhar', on: true, kind: 'everyone' });

    expect(result.current.isSearching).toBe(true);
    expect(names(result.current.data)).toEqual(first);
    // The people shown answer the query before: nothing may pick them for "dhar" yet.
    expect(result.current.answer).toBe('waiting');
    await waitFor(() => expect(result.current.isSearching).toBe(false));
    expect(result.current.answer).toBe('answered');
    expect(searchSpy).toHaveBeenLastCalledWith('dhar');
  });

  it('never shows an unrelated answer for the new query', async () => {
    const { result, rerender } = renderSearch('rhe');
    await waitFor(() => expect(names(result.current.data)).toContain('Rhea Shah'));

    rerender({ query: 'dha', on: true, kind: 'everyone' });

    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(names(result.current.data)).toContain('Dharti Galani'));
  });

  it('drops the hits as soon as the query falls below the minimum', async () => {
    const { result, rerender } = renderSearch('dha');
    await waitFor(() => expect(result.current.data).toBeDefined());

    rerender({ query: 'dh', on: true, kind: 'everyone' });

    expect(result.current).toEqual({
      data: undefined,
      isSearching: false,
      answer: 'idle',
    });
  });
});

describe('useCommandSearch — patients only (bug 170)', () => {
  it('asks for patients alone, and never shows an answer of both kinds for it', async () => {
    const { result, rerender } = renderSearch('dr');
    rerender({ query: 'dra', on: true, kind: 'everyone' });
    await waitFor(() => expect(names(result.current.data)).toEqual(['Drashtik Baldha']));
    expect(peopleAsked).toHaveBeenLastCalledWith('everyone');

    rerender({ query: 'dra', on: true, kind: 'patients' });

    // Drashtik has no patient file: the answer of both kinds must not stand in.
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.isSearching).toBe(false));
    expect(peopleAsked).toHaveBeenLastCalledWith('patients');
    expect(names(result.current.data)).toEqual([]);
  });
});

describe('useCommandSearch — a fresh answer at every opening (bug 172)', () => {
  it('asks again when the menu opens anew, so a colleague’s new person is found', async () => {
    const first = renderSearch('rhe');
    await waitFor(() => expect(names(first.result.current.data)).toEqual(['Rhea Shah']));
    first.unmount();
    server.people = [...PEOPLE, person('Rhea Mehta', 4)];

    const second = renderSearch('rhe');

    // The last answer stays up while the new one loads — the list does not blink.
    expect(names(second.result.current.data)).toEqual(['Rhea Shah']);
    await waitFor(() =>
      expect(names(second.result.current.data)).toEqual(['Rhea Shah', 'Rhea Mehta']),
    );
    expect(searchSpy).toHaveBeenCalledTimes(2);
  });
});

describe('useCommandSearch — only the people the access in force opens (View-as, bug 170)', () => {
  it('asks for people with an open lead alone, and never shows an answer of every kind for it', async () => {
    server.people = [
      person('Kiran Amin', 5, 'pat_kiranamin000000000000'),
      { ...person('Kiran Zala', 6), openLeadId: 'lead_kiranzala000000000000' },
    ];
    const { result, rerender } = renderSearch('kir');
    await waitFor(() => expect(names(result.current.data)).toHaveLength(2));

    rerender({ query: 'kir', on: true, kind: 'leads' });

    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(names(result.current.data)).toEqual(['Kiran Zala']));
    expect(peopleAsked).toHaveBeenLastCalledWith('leads');
  });
});

describe('useCommandSearch — an answer kept from before is not the answer (review of bug 172)', () => {
  /** Hold every answer until `release(query)`. */
  function holdAnswers() {
    const held = new Map<string, () => void>();
    server.hold = (query) =>
      new Promise<void>((resolve) => {
        held.set(query, resolve);
      });
    return async (query: string) => {
      await waitFor(() => expect(held.has(query)).toBe(true));
      await act(async () => held.get(query)?.());
    };
  }

  it('shows the kept answer at a new opening but waits for the fresh one — a deleted lead is not picked', async () => {
    server.people = [
      { ...person('Rhea Shah', 3), openLeadId: 'lead_rheashah000000000000' },
      person('Rhea Mehta', 4, 'pat_rheamehta000000000000'),
    ];
    const first = renderSearch('rhe');
    await waitFor(() => expect(first.result.current.answer).toBe('answered'));
    first.unmount();
    // Someone deletes Rhea Shah's lead; the next opening asks again.
    server.people = [person('Rhea Mehta', 4, 'pat_rheamehta000000000000')];
    const release = holdAnswers();

    const second = renderSearch('rhe');

    // The kept rows stay up (no blink), but nothing may pick them as the answer yet.
    expect(names(second.result.current.data)).toEqual(['Rhea Shah', 'Rhea Mehta']);
    expect(second.result.current.isSearching).toBe(true);
    expect(second.result.current.answer).toBe('waiting');

    await release('rhe');
    await waitFor(() => expect(second.result.current.answer).toBe('answered'));
    expect(names(second.result.current.data)).toEqual(['Rhea Mehta']);
  });

  it('a kept empty answer waits too — "nobody" is not said before the fresh answer', async () => {
    const first = renderSearch('ana');
    await waitFor(() => expect(first.result.current.answer).toBe('answered'));
    expect(names(first.result.current.data)).toEqual([]);
    first.unmount();
    server.people = [...PEOPLE, person('Anaya Desai', 7)];
    const release = holdAnswers();

    const second = renderSearch('ana');
    expect(second.result.current.answer).toBe('waiting');
    expect(second.result.current.isSearching).toBe(true);

    await release('ana');
    await waitFor(() =>
      expect(names(second.result.current.data)).toEqual(['Anaya Desai']),
    );
    expect(second.result.current.answer).toBe('answered');
  });

  it('a kept answer whose fresh request fails is a failed search — its rows are not offered', async () => {
    server.people = [
      { ...person('Rhea Shah', 3), openLeadId: 'lead_rheashah000000000000' },
    ];
    const first = renderSearch('rhe');
    await waitFor(() => expect(first.result.current.answer).toBe('answered'));
    first.unmount();
    // A later opening, a moment after: the lead is deleted and the fresh request fails.
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    let fail: () => void = () => undefined;
    server.hold = () =>
      new Promise<void>((_resolve, reject) => {
        fail = () => reject(new Error('offline'));
      });

    const second = renderSearch('rhe');
    expect(second.result.current.answer).toBe('waiting');
    await waitFor(() => expect(searchSpy).toHaveBeenCalledTimes(2));
    await act(async () => fail());

    await waitFor(() => expect(second.result.current.isSearching).toBe(false));
    expect(second.result.current.answer).toBe('failed');
    expect(second.result.current.data).toBeUndefined();
  });

  it('an earlier answer to the same words, in the same opening, whose re-ask fails is no answer either', async () => {
    const { result, rerender } = renderSearch('dha');
    await waitFor(() => expect(result.current.answer).toBe('answered'));
    expect(names(result.current.data)).toEqual(['Dharti Galani']);

    rerender({ query: 'dhar', on: true, kind: 'everyone' });
    await waitFor(() => expect(searchSpy).toHaveBeenCalledWith('dhar'));
    await waitFor(() => expect(result.current.answer).toBe('answered'));

    // Back to "dha": its answer is cached from earlier in this opening, and asking again fails.
    let fail: () => void = () => undefined;
    server.hold = () =>
      new Promise<void>((_resolve, reject) => {
        fail = () => reject(new Error('offline'));
      });
    rerender({ query: 'dha', on: true, kind: 'everyone' });
    await waitFor(() => expect(searchSpy).toHaveBeenCalledTimes(3));
    expect(result.current.answer).toBe('waiting');
    await act(async () => fail());

    await waitFor(() => expect(result.current.isSearching).toBe(false));
    expect(result.current.answer).toBe('failed');
    // ↵ picks from `data`: nothing to open.
    expect(result.current.data).toBeUndefined();
  });

  it('an answer that lands late never stands in for the query as typed', async () => {
    server.people = [person('Priya Agarwal', 8), person('Priyanka Rao', 9)];
    const release = holdAnswers();
    const { result, rerender } = renderSearch('pri');
    await waitFor(() => expect(searchSpy).toHaveBeenCalledWith('pri'));

    rerender({ query: 'priyan', on: true, kind: 'everyone' });
    await waitFor(() => expect(searchSpy).toHaveBeenCalledWith('priyan'));
    await release('priyan');
    await waitFor(() => expect(result.current.answer).toBe('answered'));
    expect(names(result.current.data)).toEqual(['Priyanka Rao']);

    // "pri"'s answer lands after "priyan"'s.
    await release('pri');

    expect(result.current.answer).toBe('answered');
    expect(names(result.current.data)).toEqual(['Priyanka Rao']);
  });
});
