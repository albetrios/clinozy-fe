import { type RefObject, useEffect, useEffectEvent } from 'react';

/** The paging state a list's sentinel reads (a `useCursorList` result fits). */
export interface LoadMorePaging {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: (() => void) | undefined;
}

/** Where the sentinel is watched — the list's own scroller, when it has one. */
export interface LoadMoreOptions {
  /**
   * The element that scrolls the list. Give it whenever the list scrolls in a
   * box of its own: an observer on the viewport sees that box's clip but not
   * its margin, so a sentinel a fraction of a pixel past the clip at the very
   * end (sub-pixel row heights) would never report. `null` — the scroller is
   * not mounted yet — watches nothing; left out, the viewport is the root.
   * A given scroller that does not scroll (its box grows with the list, so the
   * page scrolls instead) is passed over for the viewport: the sentinel always
   * sits inside such a box, and every page would load back to back.
   */
  root?: Element | null;
}

/**
 * How far past the scroller's end the sentinel already counts as in view: a
 * few rows, so a sub-pixel gap at the end can never strand the next page and
 * it starts loading just before the end is reached. One page of 50 rows is far
 * taller, so the pages still come one at a time.
 */
const LOAD_MORE_ROOT_MARGIN = '0px 0px 160px 0px';

/**
 * Infinite scroll over cursor pages (KICKOFF §3.5 Length; D7): the next page
 * loads when the sentinel — an element after the list's last row — scrolls
 * within {@link LOAD_MORE_ROOT_MARGIN} of the end of `root` (or the viewport).
 * A fresh observer each time a page lands (`isFetchingNextPage` → false)
 * re-checks a list that still does not fill its scroller. The shared table
 * and the Tasks list page this way.
 */
export function useLoadMoreSentinel(
  sentinelRef: RefObject<HTMLElement | null>,
  { hasNextPage, isFetchingNextPage, fetchNextPage }: LoadMorePaging,
  options: LoadMoreOptions = {},
): void {
  // Only a given root (`null` — not mounted yet — included) waits for its scroller: a root
  // forwarded as `undefined` is left out, so the viewport watches.
  const scopedToRoot = options.root !== undefined;
  const root = options.root ?? null;
  const loadMore = useEffectEvent(() => {
    if (hasNextPage && !isFetchingNextPage) fetchNextPage?.();
  });
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!(sentinel && hasNextPage) || isFetchingNextPage) return undefined;
    if (scopedToRoot && !root) return undefined;
    if (typeof IntersectionObserver === 'undefined') return undefined;
    // Re-read each time a page lands, so a list that grows to fill its box
    // switches to watching inside it.
    const watched = root && root.scrollHeight > root.clientHeight ? root : null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { root: watched, rootMargin: LOAD_MORE_ROOT_MARGIN },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, sentinelRef, scopedToRoot, root]);
}
