import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as CommandSearchApiModule from '@/shared/api/app/command-search-api.ts';
import type { CommandSearchPerson } from '@/shared/api/app/command-search-contracts.ts';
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
const server = vi.hoisted(() => ({ people: [] as CommandSearchPerson[] }));
const PEOPLE = [
  person('Dharti Galani', 1, 'pat_dharti0000000000000000'),
  person('Drashtik Baldha', 2),
  person('Rhea Shah', 3),
];

const { searchSpy, patientsOnlyAsked } = vi.hoisted(() => ({
  searchSpy: vi.fn<(query: string) => void>(),
  patientsOnlyAsked: vi.fn<(patientsOnly: boolean | undefined) => void>(),
}));

// `GET /app/contacts?q=` as a name match; the minimum is the real module's.
vi.mock('@/shared/api/app/command-search-api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof CommandSearchApiModule>();
  return {
    ...actual,
    searchAppCommands: async (
      query: string,
      { patientsOnly }: { patientsOnly?: boolean } = {},
    ) => {
      searchSpy(query);
      patientsOnlyAsked(patientsOnly);
      const q = query.trim().toLowerCase();
      return {
        people: server.people.filter(
          ({ name, patientId }) =>
            (!patientsOnly || patientId !== null) &&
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

function renderSearch(initial: string, enabled = true, patientsOnly = false) {
  return renderHook(
    ({ query, on, patients }) =>
      useCommandSearch(query, { enabled: on, patientsOnly: patients }),
    { wrapper, initialProps: { query: initial, on: enabled, patients: patientsOnly } },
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
  patientsOnlyAsked.mockClear();
  server.people = [...PEOPLE];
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
    rerender({ query: 'dha', on: true, patients: false });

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

    rerender({ query: 'dhar', on: true, patients: false });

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

    rerender({ query: 'dha', on: true, patients: false });

    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(names(result.current.data)).toContain('Dharti Galani'));
  });

  it('drops the hits as soon as the query falls below the minimum', async () => {
    const { result, rerender } = renderSearch('dha');
    await waitFor(() => expect(result.current.data).toBeDefined());

    rerender({ query: 'dh', on: true, patients: false });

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
    rerender({ query: 'dra', on: true, patients: false });
    await waitFor(() => expect(names(result.current.data)).toEqual(['Drashtik Baldha']));
    expect(patientsOnlyAsked).toHaveBeenLastCalledWith(false);

    rerender({ query: 'dra', on: true, patients: true });

    // Drashtik has no patient file: the answer of both kinds must not stand in.
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.isSearching).toBe(false));
    expect(patientsOnlyAsked).toHaveBeenLastCalledWith(true);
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
