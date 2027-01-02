import {
  focusManager,
  type InfiniteData,
  keepPreviousData,
  type QueryKey,
  useInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef } from 'react';

import type { ListPage } from '@/shared/api/fetch-list-page.ts';

/**
 * Normalized result of a cursor-paginated list: the accumulated rows plus a
 * flat control surface. Hides `useInfiniteQuery`'s `data.pages` shape from
 * consumers so panels (and their tests) stay declarative. `TPage` is the page
 * as the fetcher returns it — a page that carries more than its rows (a total,
 * per-album counts) exposes those through {@link CursorListResult.firstPage}.
 */
export interface CursorListResult<T, TPage extends ListPage<T> = ListPage<T>> {
  /** All rows fetched so far, flattened across pages. */
  rows: T[];
  /**
   * The first page as the fetcher returned it — where a list's own counts ride
   * (`total`, `albumCounts`); `undefined` until it answers.
   */
  firstPage: TPage | undefined;
  isPending: boolean;
  /** The read has answered and its last fetch did not fail (`status === 'success'`). */
  isSuccess: boolean;
  isError: boolean;
  /** Why the last fetch failed; `null` when it did not. */
  error: Error | null;
  /** The failures of these params' read so far. */
  errorUpdateCount: number;
  /** Any fetch in flight (initial load, refetch, or next page). */
  isFetching: boolean;
  /**
   * The rows on screen belong to the PREVIOUS params while the new ones load —
   * the cue for a subtle dim, never a skeleton swap. See {@link useCursorList}.
   */
  isRefreshing: boolean;
  /** Whether another page can be loaded. */
  hasNextPage: boolean;
  /** A `Load more` fetch is in flight. */
  isFetchingNextPage: boolean;
  /** Load the next keyset page (no-op when there is none). */
  fetchNextPage: () => void;
  /** Refetch from the first page (used by the error retry surface). */
  refetch: () => void;
}

/** The last part of the key a poll reads the first page under — its own query, beside the list's. */
const FIRST_PAGE_POLL = 'first-page-poll';

/** The last part of the key a poll reads every loaded page under (`pollLoadedPages`). */
const LOADED_PAGES_POLL = 'loaded-pages-poll';

/** How many loaded pages a `pollLoadedPages` tick reads at most, by default. */
const POLL_PAGE_LIMIT = 5;

/** A row's `id` as text, or `null` for a row without one. */
function rowIdOf(row: unknown): string | null {
  if (typeof row !== 'object' || row === null || !('id' in row)) return null;
  const { id } = row as { id: unknown };
  return typeof id === 'string' || typeof id === 'number' ? String(id) : null;
}

/**
 * Whether a freshly read first page still ends where the cached one did — the same rows, by
 * `id`, in the same order — so the pages after it still follow on. The forward cursors are not
 * compared: clinozy-be seals each one afresh (a new IV a mint), so two cursors to the same row
 * differ as text. A row without an `id` never matches: the loaded pages are then read again
 * rather than guessed.
 */
function sameFirstPage(cached: ListPage<unknown> | undefined, fresh: ListPage<unknown>) {
  if (!cached) return false;
  if (cached.hasMore !== fresh.hasMore) return false;
  if (cached.rows.length !== fresh.rows.length) return false;
  return cached.rows.every((row, index) => {
    const id = rowIdOf(row);
    return id !== null && id === rowIdOf(fresh.rows[index]);
  });
}

/** The `id` of a page's last row — where its forward cursor points from — or `null`. */
function lastRowIdOf(page: ListPage<unknown> | undefined): string | null {
  const last = page?.rows.at(-1);
  return last === undefined ? null : rowIdOf(last);
}

/**
 * Wraps `useInfiniteQuery` for a clinozy-be keyset list: seeds `after` from the
 * previous page's forward cursor and exposes a {@link CursorListResult}. Keyset
 * pagination is forward-only, so this surfaces `fetchNextPage`/`hasNextPage`
 * (a `Load more` affordance) rather than jump-to-page controls.
 *
 * **Search and sort live in the query key, so every keystroke is a new query.**
 * Without `placeholderData` that query starts empty: `isPending` flips true, the
 * panel swaps its rows for a skeleton, then swaps back — the list blanks and
 * refills on each keystroke, and the page jumps as its height collapses (X-2).
 * `keepPreviousData` holds the previous rows on screen instead, and
 * `isRefreshing` marks them as belonging to the old params so the panel can dim
 * them. `isPending` then means what it says: the very first load.
 *
 * A failed fetch **toasts by default** (`meta.notifyOnError`); a list that
 * renders its own inline error surface opts out with `notifyOnError: false`
 * rather than failing silently by accident (X-3).
 *
 * The fetcher may return a page wider than {@link ListPage} (`TPage`); the
 * first one comes back as `firstPage`, so a list reads its server counts
 * without re-deriving the pages.
 *
 * **A poll reads the first page, not every page loaded (G-2).** TanStack's own
 * `refetchInterval` re-reads every loaded page in turn, so a list scrolled ten
 * pages deep sent ten requests (and a joined list ten more) every tick. The
 * poll here reads the first page alone and puts it in front of the pages after
 * it — the top of a list is where new and due rows land. Only when that page
 * holds other rows, or another cursor, than before (a row crossed into or out
 * of it, so the pages after it no longer start where they did) are the loaded
 * pages read again; a keyset cursor cannot re-seat them any other way. Deeper
 * pages refresh with a write's invalidation, a retry or a new view. There is
 * no `maxPages` cap: clinozy-be's keyset lists only page forward, and TanStack
 * drops the FIRST page past the cap, which nothing could then load back.
 *
 * **`pollLoadedPages` reads every loaded page on a tick instead** — for a list where a change
 * deep down must show within a tick too (the Agenda on a busy day: a visit moved on page two).
 * The pages are read in order, each from the fresh one before it, and swapped in at once, so
 * the rows on screen — and the scroll place — stay until the new ones are there. A tick is
 * skipped while any fetch of the list is out, or while `pausePolling` says a write is out; an
 * answer is dropped when a write paused it or patched the rows while it was out. The clock
 * itself never restarts: a skipped tick waits for the next one. A row that moved to a later page
 * between two of the tick's reads shows once, where it was read first.
 *
 * **Cost:** one request per page read, each after the one before — at most `pollPageLimit`
 * (default 5) a tick. Loaded pages past the limit are kept as they are (less any row the fresh
 * pages now hold) until a write's invalidation, a retry or a new view reads them — while the fresh
 * pages still end at the cursor they began from. When a row crossed that boundary they are let go,
 * and `Load more` reads on from the fresh cursor, so no row falls between the two.
 */
export function useCursorList<T, TPage extends ListPage<T> = ListPage<T>>(args: {
  queryKey: QueryKey;
  queryFn: (after: string | undefined) => Promise<TPage & ListPage<T>>;
  enabled?: boolean;
  /** Toast the mapped error on failure (default: true). */
  notifyOnError?: boolean;
  /**
   * Read the first page again this often, in ms, while the tab is visible (default: no
   * polling) — the pages after it only when it moved (see {@link useCursorList}).
   */
  refetchInterval?: number;
  /** Read every loaded page again when the window regains focus (default: TanStack's own). */
  refetchOnWindowFocus?: boolean;
  /**
   * `'always'`: read the loaded pages again on each opening, however fresh the cached copy — a
   * screen another desk writes under (default: TanStack's own, only when stale). The rows on
   * screen stay while it reads.
   */
  refetchOnMount?: boolean | 'always';
  /**
   * A poll tick reads every loaded page, not the first alone (default: false) — see
   * {@link useCursorList}.
   */
  pollLoadedPages?: boolean;
  /**
   * The most pages a `pollLoadedPages` tick reads (default 5); deeper loaded pages stay as they are.
   */
  pollPageLimit?: number;
  /**
   * Whether a write is out that a poll would undo on screen (its optimistic patch): the tick is
   * skipped, and an answer that comes back while it is true is dropped. Read at each tick, so
   * the clock keeps its pace (default: never paused).
   */
  pausePolling?: () => boolean;
}): CursorListResult<T, TPage> {
  const queryClient = useQueryClient();
  const notifyOnError = args.notifyOnError ?? true;
  const enabled = args.enabled ?? true;
  const query = useInfiniteQuery({
    queryKey: args.queryKey,
    queryFn: ({ pageParam }) => args.queryFn(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.hasMore ? (last.next ?? undefined) : undefined),
    placeholderData: keepPreviousData,
    meta: { notifyOnError },
    ...(args.enabled !== undefined ? { enabled: args.enabled } : {}),
    ...(args.refetchOnWindowFocus !== undefined
      ? { refetchOnWindowFocus: args.refetchOnWindowFocus }
      : {}),
    ...(args.refetchOnMount !== undefined ? { refetchOnMount: args.refetchOnMount } : {}),
  });

  const { fetchNextPage, refetch: refetchLoadedPages } = query;

  /**
   * `pollLoadedPages`: the loaded pages up to `pollPageLimit`, in order, each from the fresh one
   * before it, then the deeper loaded pages as they were — when the fresh chain still joins them
   * (its last page ends on the row the old one did); otherwise the list ends at the fresh pages.
   * A row already read on an earlier page
   * of this tick — it moved down between two reads — is left out of the later page, so no row
   * shows twice.
   */
  const readLoadedPages = async (
    loaded: InfiniteData<TPage, string | undefined>,
  ): Promise<InfiniteData<TPage, string | undefined>> => {
    const limit = Math.min(loaded.pages.length, args.pollPageLimit ?? POLL_PAGE_LIMIT);
    const seen = new Set<string>();
    const unseen = (page: TPage): TPage => {
      const rows = page.rows.filter((row) => {
        const id = rowIdOf(row);
        if (id === null) return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      return rows.length === page.rows.length ? page : { ...page, rows };
    };
    const pages: TPage[] = [];
    const pageParams: (string | undefined)[] = [];
    let after: string | undefined;
    let more = true;
    let lastFresh: TPage | undefined;
    for (let index = 0; index < limit && more; index += 1) {
      const page = await args.queryFn(after);
      lastFresh = page;
      pages.push(unseen(page));
      pageParams.push(after);
      more = page.hasMore && Boolean(page.next);
      after = page.next ?? undefined;
    }
    // The deeper pages follow on only where the fresh chain ends where they were read from: its
    // last page ends on the same row the loaded one did (by `id` — the cursors themselves are
    // sealed afresh each read, so never equal as text). A row that crossed that boundary (an
    // insert or delete above it) moves it; a row lying between the two would then be missing,
    // tick after tick. So the list ends at the fresh pages instead, and its next page is read
    // from the fresh cursor.
    // …and no row the loaded pages above it held has left them: a reschedule can move a row below
    // the boundary while a new one lands above it, keeping the same last row — the moved row would
    // then sit in no page at all.
    const freshIds = new Set(pages.flatMap((page) => page.rows.map(rowIdOf)));
    const joins =
      pages.length === limit &&
      lastRowIdOf(lastFresh) !== null &&
      lastRowIdOf(lastFresh) === lastRowIdOf(loaded.pages[limit - 1]) &&
      loaded.pages.slice(0, limit).every((page) =>
        page.rows.every((row) => {
          const id = rowIdOf(row);
          return id !== null && freshIds.has(id);
        }),
      );
    if (more && limit < loaded.pages.length && joins) {
      pages.push(...loaded.pages.slice(limit).map(unseen));
      pageParams.push(...loaded.pageParams.slice(limit));
    }
    return { pages, pageParams };
  };

  /** One poll tick: the first page alone, unless it is all there is or it moved. */
  const pollFirstPage = useEffectEvent(async () => {
    const queryKey = args.queryKey;
    const paused = () => args.pausePolling?.() ?? false;
    if (paused()) return;
    const state =
      queryClient.getQueryState<InfiniteData<TPage, string | undefined>>(queryKey);
    // A first load, a next page or a refetch is already out: its answer is as fresh.
    if (state?.fetchStatus !== 'idle') return;
    const loaded = state.data;
    if (loaded && args.pollLoadedPages) {
      let fresh: InfiniteData<TPage, string | undefined>;
      try {
        fresh = await queryClient.query({
          queryKey: [...queryKey, LOADED_PAGES_POLL],
          queryFn: () => readLoadedPages(loaded),
          staleTime: 0,
          gcTime: 0,
          meta: { notifyOnError },
        });
      } catch {
        return; // said by the query cache; the rows on screen stay
      }
      // A write went out, or a next page, a write's patch or a refetch landed: what it wrote stands.
      if (paused() || queryClient.getQueryData(queryKey) !== loaded) return;
      queryClient.setQueryData(queryKey, fresh);
      return;
    }
    if (!loaded || loaded.pages.length <= 1) {
      await refetchLoadedPages().catch(() => undefined);
      return;
    }
    let head: TPage;
    try {
      // A query of its own, so a failed poll is reported, toasted and retried like any read,
      // and a workspace switch cancels it with the rest of the organization's reads.
      head = await queryClient.query({
        queryKey: [...queryKey, FIRST_PAGE_POLL],
        queryFn: () => args.queryFn(undefined),
        staleTime: 0,
        gcTime: 0,
        meta: { notifyOnError },
      });
    } catch {
      return; // said by the query cache; the rows on screen stay
    }
    // A next page, a write's patch or a refetch landed meanwhile: what it wrote stands.
    if (paused() || queryClient.getQueryData(queryKey) !== loaded) return;
    if (!sameFirstPage(loaded.pages[0], head)) {
      await refetchLoadedPages().catch(() => undefined);
      return;
    }
    queryClient.setQueryData<InfiniteData<TPage, string | undefined>>(queryKey, {
      ...loaded,
      pages: [head, ...loaded.pages.slice(1)],
    });
  });

  const pollEvery = args.refetchInterval;
  useEffect(() => {
    if (pollEvery === undefined || !enabled) return;
    const timer = setInterval(() => {
      // As TanStack's own interval: no polling while the tab is in the background.
      if (focusManager.isFocused()) void pollFirstPage();
    }, pollEvery);
    return () => clearInterval(timer);
  }, [pollEvery, enabled]);
  const nextPageInFlight = useRef(false);

  /**
   * Single-flight `Load more`. `disabled={isFetchingNextPage}` is React state
   * and only lands a render later, so a double-click fires the handler twice and
   * appends the same page twice. The ref flips inside the first call
   * (agent-os/rules/fe-resilient-interactions.mdc section 1).
   */
  const loadNextPage = useCallback(() => {
    if (nextPageInFlight.current) return;
    nextPageInFlight.current = true;
    fetchNextPage()
      .catch(() => {
        // Errors surface through the query's own isError state; nothing to do.
      })
      .finally(() => {
        nextPageInFlight.current = false;
      });
  }, [fetchNextPage]);

  // One array per fetched result, not per render: a table keyed on it keeps its
  // row model, and a screen can tell new rows from the same rows (the last copy).
  const { data } = query;
  const rows = useMemo(() => data?.pages.flatMap((page) => page.rows) ?? [], [data]);

  return {
    rows,
    firstPage: data?.pages[0],
    isPending: query.isPending,
    isSuccess: query.isSuccess,
    isError: query.isError,
    error: query.error,
    errorUpdateCount: query.errorUpdateCount,
    isFetching: query.isFetching,
    isRefreshing: query.isPlaceholderData,
    hasNextPage: query.hasNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
    fetchNextPage: loadNextPage,
    refetch: () => {
      query.refetch().catch(() => {
        // Errors surface through the query's own isError state; nothing to do.
      });
    },
  };
}
