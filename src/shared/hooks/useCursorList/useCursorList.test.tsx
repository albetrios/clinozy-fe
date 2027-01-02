import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ListPage } from '@/shared/api/fetch-list-page.ts';

import { useCursorList } from './useCursorList.ts';

type Row = { id: string };

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
});

describe('useCursorList', () => {
  it('flattens the first page into rows and reflects hasNextPage', async () => {
    const queryFn = vi
      .fn<(after: string | undefined) => Promise<ListPage<Row>>>()
      .mockResolvedValue({
        rows: [{ id: 'a' }, { id: 'b' }],
        next: 'cur_1',
        hasMore: true,
      });

    const { result } = renderHook(
      () => useCursorList<Row>({ queryKey: ['list', 'a'], queryFn }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    expect(result.current.rows).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(result.current.hasNextPage).toBe(true);
    expect(queryFn).toHaveBeenCalledWith(undefined);
  });

  it('hands back the first page as fetched, wider than a ListPage, and isSuccess', async () => {
    type CountedPage = ListPage<Row> & { total: number | null };
    const queryFn = vi
      .fn<(after: string | undefined) => Promise<CountedPage>>()
      .mockResolvedValueOnce({
        rows: [{ id: 'a' }],
        next: 'cur_1',
        hasMore: true,
        total: 2,
      })
      .mockResolvedValueOnce({
        rows: [{ id: 'b' }],
        next: null,
        hasMore: false,
        total: 9,
      });

    const { result } = renderHook(
      () => useCursorList({ queryKey: ['list', 'counted'], queryFn }),
      { wrapper },
    );

    expect(result.current.firstPage).toBeUndefined();
    expect(result.current.isSuccess).toBe(false);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.firstPage?.total).toBe(2);

    act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    // The counts stay the first page's: a later page does not replace them.
    expect(result.current.firstPage?.total).toBe(2);
  });

  it('keeps one rows array per fetched result, not one per render', async () => {
    const queryFn = vi
      .fn<(after: string | undefined) => Promise<ListPage<Row>>>()
      .mockResolvedValue({ rows: [{ id: 'a' }], next: null, hasMore: false });

    const { result, rerender } = renderHook(
      () => useCursorList<Row>({ queryKey: ['list', 'stable'], queryFn }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    const rows = result.current.rows;
    rerender();
    expect(result.current.rows).toBe(rows);
  });

  it('accumulates rows and passes the forward cursor as `after` on fetchNextPage', async () => {
    const queryFn = vi
      .fn<(after: string | undefined) => Promise<ListPage<Row>>>()
      .mockResolvedValueOnce({ rows: [{ id: 'a' }], next: 'cur_1', hasMore: true })
      .mockResolvedValueOnce({ rows: [{ id: 'b' }], next: null, hasMore: false });

    const { result } = renderHook(
      () => useCursorList<Row>({ queryKey: ['list', 'b'], queryFn }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    result.current.fetchNextPage();

    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    expect(result.current.rows).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(result.current.hasNextPage).toBe(false);
    expect(queryFn).toHaveBeenNthCalledWith(2, 'cur_1');
  });

  it('keeps the previous rows on screen while new params load (X-2)', async () => {
    // search/sort live in the query key, so a keystroke is a whole new query.
    // Assigned synchronously by the Promise executor below.
    let resolveSecond!: (page: ListPage<Row>) => void;
    const queryFn = vi
      .fn<(after: string | undefined) => Promise<ListPage<Row>>>()
      .mockResolvedValueOnce({ rows: [{ id: 'a' }], next: null, hasMore: false })
      .mockImplementationOnce(
        () =>
          new Promise<ListPage<Row>>((resolve) => {
            resolveSecond = resolve;
          }),
      );

    const { result, rerender } = renderHook(
      ({ q }: { q: string }) =>
        useCursorList<Row>({ queryKey: ['list', 'search', q], queryFn }),
      { wrapper, initialProps: { q: '' } },
    );

    await waitFor(() => expect(result.current.rows).toHaveLength(1));

    rerender({ q: 'ad' });

    // Without keepPreviousData this is the frame that blanks: rows empty,
    // isPending true, and the panel swaps the list for a skeleton.
    await waitFor(() => expect(result.current.isRefreshing).toBe(true));
    expect(result.current.rows).toEqual([{ id: 'a' }]);
    expect(result.current.isPending).toBe(false);

    await act(async () => {
      resolveSecond({ rows: [{ id: 'ada' }], next: null, hasMore: false });
    });
    await waitFor(() => expect(result.current.rows).toEqual([{ id: 'ada' }]));
    expect(result.current.isRefreshing).toBe(false);
  });

  it('sends one page request for a double-clicked Load more', async () => {
    const queryFn = vi
      .fn<(after: string | undefined) => Promise<ListPage<Row>>>()
      .mockResolvedValueOnce({ rows: [{ id: 'a' }], next: 'cur_1', hasMore: true })
      .mockResolvedValue({ rows: [{ id: 'b' }], next: null, hasMore: false });

    const { result } = renderHook(
      () => useCursorList<Row>({ queryKey: ['list', 'dbl'], queryFn }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.rows).toHaveLength(1));

    // Both clicks land in one frame — `disabled={isFetchingNextPage}` has not
    // re-rendered yet, so only the synchronous ref can stop the second fetch.
    act(() => {
      result.current.fetchNextPage();
      result.current.fetchNextPage();
    });

    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  it('toasts a failed fetch by default, and stays quiet only when asked (X-3)', async () => {
    const seen: unknown[] = [];
    client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
      queryCache: new QueryCache({
        onError: (_error, query) => seen.push(query.meta?.notifyOnError),
      }),
    });
    const queryFn = vi
      .fn<(after: string | undefined) => Promise<ListPage<Row>>>()
      .mockRejectedValue(new Error('500'));

    const { result } = renderHook(
      () => useCursorList<Row>({ queryKey: ['list', 'loud'], queryFn }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isError).toBe(true));

    const quiet = renderHook(
      () =>
        useCursorList<Row>({
          queryKey: ['list', 'quiet'],
          queryFn,
          notifyOnError: false,
        }),
      { wrapper },
    );
    await waitFor(() => expect(quiet.result.current.isError).toBe(true));

    expect(seen).toEqual([true, false]);
  });

  it('reads a fresh cached list again on opening only with refetchOnMount "always"', async () => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 5 * 60_000 } },
    });
    const queryFn = vi
      .fn<(after: string | undefined) => Promise<ListPage<Row>>>()
      .mockResolvedValueOnce({ rows: [{ id: 'a' }], next: null, hasMore: false })
      .mockResolvedValue({
        rows: [{ id: 'b' }, { id: 'a' }],
        next: null,
        hasMore: false,
      });
    const first = renderHook(
      () => useCursorList<Row>({ queryKey: ['list', 'opening'], queryFn }),
      { wrapper },
    );
    await waitFor(() => expect(first.result.current.rows).toHaveLength(1));
    first.unmount();

    const plain = renderHook(
      () => useCursorList<Row>({ queryKey: ['list', 'opening'], queryFn }),
      { wrapper },
    );
    plain.unmount();
    expect(queryFn).toHaveBeenCalledTimes(1);

    const fresh = renderHook(
      () =>
        useCursorList<Row>({
          queryKey: ['list', 'opening'],
          queryFn,
          refetchOnMount: 'always',
        }),
      { wrapper },
    );
    // The cached rows stay on screen while it reads.
    expect(fresh.result.current.rows).toHaveLength(1);
    await waitFor(() => expect(fresh.result.current.rows).toHaveLength(2));
    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  it('polls a one-page list at the given interval, and not without one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const queryFn = vi
        .fn<(after: string | undefined) => Promise<ListPage<Row>>>()
        .mockResolvedValue({ rows: [{ id: 'a' }], next: null, hasMore: false });
      const still = vi
        .fn<(after: string | undefined) => Promise<ListPage<Row>>>()
        .mockResolvedValue({ rows: [{ id: 'b' }], next: null, hasMore: false });

      renderHook(
        () =>
          useCursorList<Row>({
            queryKey: ['list', 'poll'],
            queryFn,
            refetchInterval: 60_000,
          }),
        { wrapper },
      );
      renderHook(
        () => useCursorList<Row>({ queryKey: ['list', 'still'], queryFn: still }),
        {
          wrapper,
        },
      );
      await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
      expect(still).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  /** Three pages loaded under a 60s poll; `pages` answers each cursor (`undefined` = the first). */
  async function threePagesPolled(pages: Map<string | undefined, ListPage<Row>>) {
    const queryFn = vi.fn<(after: string | undefined) => Promise<ListPage<Row>>>(
      async (after) => pages.get(after) ?? { rows: [], next: null, hasMore: false },
    );
    const view = renderHook(
      () =>
        useCursorList<Row>({
          queryKey: ['list', 'deep'],
          queryFn,
          refetchInterval: 60_000,
        }),
      { wrapper },
    );
    await waitFor(() => expect(view.result.current.rows).toHaveLength(2));
    act(() => view.result.current.fetchNextPage());
    await waitFor(() => expect(view.result.current.rows).toHaveLength(4));
    act(() => view.result.current.fetchNextPage());
    await waitFor(() => expect(view.result.current.rows).toHaveLength(5));
    queryFn.mockClear();
    return { ...view, queryFn };
  }

  const firstPage = (...ids: string[]): ListPage<Row> => ({
    rows: ids.map((id) => ({ id })),
    next: 'cur_2',
    hasMore: true,
  });

  it('reads the first page alone when its rows are unchanged, though its cursor is minted afresh (G-2)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const pages = new Map<string | undefined, ListPage<Row>>([
        [undefined, firstPage('a', 'b')],
        ['cur_2', { rows: [{ id: 'c' }, { id: 'd' }], next: 'cur_3', hasMore: true }],
        ['cur_3', { rows: [{ id: 'e' }], next: null, hasMore: false }],
      ]);
      const { result, queryFn } = await threePagesPolled(pages);

      // clinozy-be seals each cursor with a new IV: the same position, a different string.
      pages.set(undefined, { ...firstPage('a', 'b'), next: 'cur_2_resealed' });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
      expect(queryFn).toHaveBeenCalledWith(undefined);
      expect(result.current.rows.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads the first page alone on a poll tick, however many pages are loaded (G-2)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const pages = new Map<string | undefined, ListPage<Row>>([
        [undefined, firstPage('a', 'b')],
        ['cur_2', { rows: [{ id: 'c' }, { id: 'd' }], next: 'cur_3', hasMore: true }],
        ['cur_3', { rows: [{ id: 'e' }], next: null, hasMore: false }],
      ]);
      const { result, queryFn } = await threePagesPolled(pages);

      // The same rows come back, one of them changed: one request, the change on screen.
      pages.set(undefined, {
        ...firstPage('a', 'b'),
        rows: [{ id: 'a' }, { id: 'b', seen: true } as Row],
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      await waitFor(() =>
        expect(result.current.rows[1]).toEqual({ id: 'b', seen: true }),
      );
      expect(queryFn).toHaveBeenCalledTimes(1);
      expect(queryFn).toHaveBeenCalledWith(undefined);
      expect(result.current.rows.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads the loaded pages again when the first page moved — a row crossed its end', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const pages = new Map<string | undefined, ListPage<Row>>([
        [undefined, firstPage('a', 'b')],
        ['cur_2', { rows: [{ id: 'c' }, { id: 'd' }], next: 'cur_3', hasMore: true }],
        ['cur_3', { rows: [{ id: 'e' }], next: null, hasMore: false }],
      ]);
      const { result, queryFn } = await threePagesPolled(pages);

      // `a` was resolved elsewhere: `c` moves up, every page after the first starts one later.
      pages.set(undefined, {
        rows: [{ id: 'b' }, { id: 'c' }],
        next: 'cur_2b',
        hasMore: true,
      });
      pages.set('cur_2b', {
        rows: [{ id: 'd' }, { id: 'e' }],
        next: null,
        hasMore: false,
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      await waitFor(() =>
        expect(result.current.rows.map((row) => row.id)).toEqual(['b', 'c', 'd', 'e']),
      );
      // The poll's own read of the first page, then the loaded pages read again.
      expect(queryFn.mock.calls.map(([after]) => after)).toEqual([
        undefined,
        undefined,
        'cur_2b',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops a poll answer when a write patched the rows while it was out', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const pages = new Map<string | undefined, ListPage<Row>>([
        [undefined, firstPage('a', 'b')],
        ['cur_2', { rows: [{ id: 'c' }, { id: 'd' }], next: 'cur_3', hasMore: true }],
        ['cur_3', { rows: [{ id: 'e' }], next: null, hasMore: false }],
      ]);
      const { result, queryFn } = await threePagesPolled(pages);
      // The poll's read of the first page is held, as on a slow line.
      const held: { answer?: (page: ListPage<Row>) => void } = {};
      queryFn.mockImplementationOnce(
        () =>
          new Promise<ListPage<Row>>((resolve) => {
            held.answer = resolve;
          }),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(queryFn).toHaveBeenCalledTimes(1);

      // A write patches the first row meanwhile (an optimistic status move).
      act(() => {
        client.setQueryData<{ pages: ListPage<Row>[]; pageParams: unknown[] }>(
          ['list', 'deep'],
          (old) =>
            old && {
              ...old,
              pages: old.pages.map((page, index) =>
                index === 0
                  ? { ...page, rows: [{ id: 'a', patched: true } as Row, { id: 'b' }] }
                  : page,
              ),
            },
        );
      });
      // The poll's answer, read before the write, lands after it: it is dropped.
      await act(async () => {
        held.answer?.(firstPage('a', 'b'));
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(result.current.rows[0]).toEqual({ id: 'a', patched: true });
      expect(result.current.rows.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('pollLoadedPages: a tick reads every loaded page, so a change deep down shows', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const pages = new Map<string | undefined, ListPage<Row>>([
        [undefined, firstPage('a', 'b')],
        ['cur_2', { rows: [{ id: 'c' }, { id: 'd' }], next: null, hasMore: false }],
      ]);
      const queryFn = vi.fn<(after: string | undefined) => Promise<ListPage<Row>>>(
        async (after) => pages.get(after) ?? { rows: [], next: null, hasMore: false },
      );
      const { result } = renderHook(
        () =>
          useCursorList<Row>({
            queryKey: ['list', 'all-pages'],
            queryFn,
            refetchInterval: 60_000,
            pollLoadedPages: true,
          }),
        { wrapper },
      );
      await waitFor(() => expect(result.current.rows).toHaveLength(2));
      act(() => result.current.fetchNextPage());
      await waitFor(() => expect(result.current.rows).toHaveLength(4));
      const shown = result.current.rows;
      queryFn.mockClear();

      // `d`, on page two, changed; page one holds the same rows.
      pages.set('cur_2', {
        rows: [{ id: 'c' }, { id: 'd', moved: true } as Row],
        next: null,
        hasMore: false,
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });

      await waitFor(() =>
        expect(result.current.rows[3]).toEqual({ id: 'd', moved: true }),
      );
      expect(queryFn.mock.calls.map(([after]) => after)).toEqual([undefined, 'cur_2']);
      // The same rows stay the same objects: nothing on screen re-mounts.
      expect(result.current.rows[0]).toBe(shown[0]);
      expect(result.current.hasNextPage).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('pausePolling: skips a tick while a write is out and drops an answer it came back to', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let writing = false;
      const held: { answer?: (page: ListPage<Row>) => void } = {};
      const queryFn = vi.fn<(after: string | undefined) => Promise<ListPage<Row>>>(
        async () => ({ rows: [{ id: 'a' }], next: null, hasMore: false }),
      );
      const { result } = renderHook(
        () =>
          useCursorList<Row>({
            queryKey: ['list', 'paused'],
            queryFn,
            refetchInterval: 60_000,
            pollLoadedPages: true,
            pausePolling: () => writing,
          }),
        { wrapper },
      );
      await waitFor(() => expect(result.current.rows).toHaveLength(1));
      queryFn.mockClear();

      writing = true;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(queryFn).not.toHaveBeenCalled();

      // The clock kept its pace: the next tick is 60 s after the last, and it reads.
      writing = false;
      queryFn.mockImplementationOnce(
        () =>
          new Promise<ListPage<Row>>((resolve) => {
            held.answer = resolve;
          }),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(queryFn).toHaveBeenCalledTimes(1);

      // A write goes out while the answer is on its way: the answer is dropped.
      writing = true;
      await act(async () => {
        held.answer?.({
          rows: [{ id: 'a' }, { id: 'stale' }],
          next: null,
          hasMore: false,
        });
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(result.current.rows).toEqual([{ id: 'a' }]);
    } finally {
      vi.useRealTimers();
    }
  });

  /** Pages answered from `pages`, loaded `count` deep under a 60 s `pollLoadedPages` poll. */
  async function loadedPagesPolled(
    pages: Map<string | undefined, ListPage<Row>>,
    count: number,
    pollPageLimit?: number,
  ) {
    const queryFn = vi.fn<(after: string | undefined) => Promise<ListPage<Row>>>(
      async (after) => pages.get(after) ?? { rows: [], next: null, hasMore: false },
    );
    const view = renderHook(
      () =>
        useCursorList<Row>({
          queryKey: ['list', 'polled-pages'],
          queryFn,
          refetchInterval: 60_000,
          pollLoadedPages: true,
          ...(pollPageLimit !== undefined && { pollPageLimit }),
        }),
      { wrapper },
    );
    await waitFor(() => expect(view.result.current.isSuccess).toBe(true));
    for (let page = 1; page < count; page += 1) {
      const before = queryFn.mock.calls.length;
      act(() => view.result.current.fetchNextPage());
      await waitFor(() => expect(queryFn.mock.calls).toHaveLength(before + 1));
      await waitFor(() => expect(view.result.current.isFetchingNextPage).toBe(false));
    }
    queryFn.mockClear();
    return { ...view, queryFn };
  }

  it('pollLoadedPages: a row that moved down between two reads of a tick shows once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const pages = new Map<string | undefined, ListPage<Row>>([
        [undefined, firstPage('a', 'b')],
        ['cur_2', { rows: [{ id: 'c' }, { id: 'd' }], next: null, hasMore: false }],
      ]);
      const { result } = await loadedPagesPolled(pages, 2);
      expect(result.current.rows.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd']);

      // Page one is read with `a` still on it; `a` is then moved after `c` before page two is read.
      pages.set('cur_2', {
        rows: [{ id: 'c' }, { id: 'a' }, { id: 'd' }],
        next: null,
        hasMore: false,
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });

      await waitFor(() =>
        expect(result.current.rows.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd']),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('pollLoadedPages: reads at most `pollPageLimit` pages a tick and keeps the deeper ones', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const pages = new Map<string | undefined, ListPage<Row>>([
        [undefined, firstPage('a', 'b')],
        ['cur_2', { rows: [{ id: 'c' }, { id: 'd' }], next: 'cur_3', hasMore: true }],
        ['cur_3', { rows: [{ id: 'e' }], next: null, hasMore: false }],
      ]);
      const { result, queryFn } = await loadedPagesPolled(pages, 3, 2);
      expect(result.current.rows.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd', 'e']);

      pages.set('cur_2', {
        rows: [{ id: 'c', moved: true } as Row, { id: 'd' }],
        next: 'cur_3',
        hasMore: true,
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });

      await waitFor(() =>
        expect(result.current.rows[2]).toEqual({ id: 'c', moved: true }),
      );
      expect(queryFn.mock.calls.map(([after]) => after)).toEqual([undefined, 'cur_2']);
      expect(result.current.rows.map((row) => row.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
      expect(result.current.hasNextPage).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  /**
   * A keyset server over `ids` (in order), two rows a page, each page's cursor the id of its last
   * row — so an insert or delete above a page boundary moves the cursors after it, as in clinozy-be.
   * Each cursor is minted afresh (`<id>~<mint>`), as clinozy-be seals one with a new IV every read:
   * two cursors to the same row never match as text.
   */
  let mints = 0;
  function keysetPages(ids: string[]) {
    return (after: string | undefined): ListPage<Row> => {
      const afterId = after?.split('~')[0];
      const start = afterId === undefined ? 0 : ids.findIndex((id) => id > afterId);
      const from = start === -1 ? ids.length : start;
      const rows = ids.slice(from, from + 2).map((id) => ({ id }));
      const hasMore = from + 2 < ids.length;
      mints += 1;
      const lastId = rows.at(-1)?.id;
      return { rows, next: hasMore && lastId ? `${lastId}~${mints}` : null, hasMore };
    };
  }

  /** `ids` loaded `count` pages deep under a `pollLoadedPages` poll reading `pollPageLimit` pages. */
  async function keysetPolled(
    ids: { current: string[] },
    count: number,
    pollPageLimit: number,
  ) {
    const queryFn = vi.fn<(after: string | undefined) => Promise<ListPage<Row>>>(
      async (after) => keysetPages(ids.current)(after),
    );
    const view = renderHook(
      () =>
        useCursorList<Row>({
          queryKey: ['list', 'keyset-polled'],
          queryFn,
          refetchInterval: 60_000,
          pollLoadedPages: true,
          pollPageLimit,
        }),
      { wrapper },
    );
    await waitFor(() => expect(view.result.current.isSuccess).toBe(true));
    for (let page = 1; page < count; page += 1) {
      const before = queryFn.mock.calls.length;
      act(() => view.result.current.fetchNextPage());
      await waitFor(() => expect(queryFn.mock.calls).toHaveLength(before + 1));
      await waitFor(() => expect(view.result.current.isFetchingNextPage).toBe(false));
    }
    queryFn.mockClear();
    return { ...view, queryFn };
  }

  /** Every id on screen once each, and the rest loadable with `Load more`, in server order. */
  async function loadEverything(result: {
    current: ReturnType<typeof useCursorList<Row>>;
  }) {
    while (result.current.hasNextPage) {
      const shown = result.current.rows.length;
      act(() => result.current.fetchNextPage());
      await waitFor(() => expect(result.current.rows.length).toBeGreaterThan(shown));
      await waitFor(() => expect(result.current.isFetchingNextPage).toBe(false));
    }
    return result.current.rows.map((row) => row.id);
  }

  it('pollLoadedPages: a row inserted above the page-limit boundary loses no row past it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      // Six pages loaded, five read a tick: page six (`k`, `l`) is kept from the cursor `j`.
      const ids = {
        current: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm'],
      };
      const { result } = await keysetPolled(ids, 6, 5);
      expect(result.current.rows.map((row) => row.id)).toEqual(ids.current.slice(0, 12));

      // A row lands on page one: every boundary moves a row down, so page five now ends at `i`
      // and `j` lies between the fresh cursor and the kept page's.
      ids.current = ['a', 'aa', ...ids.current.slice(1)];
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });

      await waitFor(() =>
        expect(result.current.rows.map((row) => row.id)).toContain('aa'),
      );
      // No gap: the rows on screen are the list's head, in order, and the rest loads after them.
      expect(result.current.rows.map((row) => row.id)).toEqual(ids.current.slice(0, 10));
      expect(result.current.hasNextPage).toBe(true);
      expect(await loadEverything(result)).toEqual(ids.current);
    } finally {
      vi.useRealTimers();
    }
  });

  it('pollLoadedPages: a row rescheduled below the boundary while one lands above it is not lost', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      // Rows sorted by a key, as appointments are by date and time: a reschedule keeps the id and
      // moves the key. Two rows a page, the cursor past the last row's key, minted afresh.
      const rows = {
        current: 'abcdefghijklm'.split('').map((id) => ({ id, key: id })),
      };
      const sorted = () => [...rows.current].sort((x, y) => x.key.localeCompare(y.key));
      const queryFn = vi.fn<(after: string | undefined) => Promise<ListPage<Row>>>(
        async (after) => {
          const afterKey = after?.split('~')[0];
          const all = sorted();
          const start =
            afterKey === undefined ? 0 : all.findIndex((row) => row.key > afterKey);
          const from = start === -1 ? all.length : start;
          const page = all.slice(from, from + 2);
          const hasMore = from + 2 < all.length;
          mints += 1;
          const lastKey = page.at(-1)?.key;
          return {
            rows: page.map(({ id }) => ({ id })),
            next: hasMore && lastKey ? `${lastKey}~${mints}` : null,
            hasMore,
          };
        },
      );
      const view = renderHook(
        () =>
          useCursorList<Row>({
            queryKey: ['list', 'keyset-rescheduled'],
            queryFn,
            refetchInterval: 60_000,
            pollLoadedPages: true,
            pollPageLimit: 5,
          }),
        { wrapper },
      );
      await waitFor(() => expect(view.result.current.isSuccess).toBe(true));
      for (let page = 1; page < 6; page += 1) {
        const before = queryFn.mock.calls.length;
        act(() => view.result.current.fetchNextPage());
        await waitFor(() => expect(queryFn.mock.calls).toHaveLength(before + 1));
        await waitFor(() => expect(view.result.current.isFetchingNextPage).toBe(false));
      }

      // `b` moves to between `k` and `l`; `aa` is booked at the top. Page five still ends at `j`.
      rows.current = [
        { id: 'aa', key: 'aa' },
        ...rows.current.map((row) => (row.id === 'b' ? { id: 'b', key: 'kk' } : row)),
      ];
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      await waitFor(() =>
        expect(view.result.current.rows.map((row) => row.id)).toContain('aa'),
      );

      expect(await loadEverything(view.result)).toEqual(sorted().map((row) => row.id));
    } finally {
      vi.useRealTimers();
    }
  });

  it('pollLoadedPages: a row deleted above the page-limit boundary shows every other row once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const ids = {
        current: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm'],
      };
      const { result } = await keysetPolled(ids, 6, 5);

      // A row leaves page one: every boundary moves a row up, so page five now ends at `k`.
      ids.current = ids.current.filter((id) => id !== 'b');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });

      await waitFor(() =>
        expect(result.current.rows.map((row) => row.id)).not.toContain('b'),
      );
      expect(result.current.rows.map((row) => row.id)).toEqual(ids.current.slice(0, 10));
      expect(await loadEverything(result)).toEqual(ids.current);
    } finally {
      vi.useRealTimers();
    }
  });

  it('pollLoadedPages: keeps the deeper pages when the fresh pages still join them', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const ids = {
        current: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm'],
      };
      const { result, queryFn } = await keysetPolled(ids, 6, 5);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });

      await waitFor(() => expect(queryFn).toHaveBeenCalledTimes(5));
      // Read from the rows each cursor points past (the cursors themselves are minted afresh).
      expect(queryFn.mock.calls.map(([after]) => after?.split('~')[0])).toEqual([
        undefined,
        'b',
        'd',
        'f',
        'h',
      ]);
      expect(result.current.rows.map((row) => row.id)).toEqual(ids.current.slice(0, 12));
      expect(result.current.hasNextPage).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not fetch when disabled', () => {
    const queryFn = vi
      .fn<(after: string | undefined) => Promise<ListPage<Row>>>()
      .mockResolvedValue({ rows: [], next: null, hasMore: false });

    renderHook(
      () => useCursorList<Row>({ queryKey: ['list', 'c'], queryFn, enabled: false }),
      { wrapper },
    );

    expect(queryFn).not.toHaveBeenCalled();
  });
});
