import {
  hashKey,
  type InfiniteData,
  type QueryKey,
  useQueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';

import { reportError } from '@/shared/errors/errorHandler.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import {
  holdRemovalBehindUndo,
  makeWayForRemoval,
  type RemovalSchedule,
  sendPendingRemoval,
} from './pending-removals.ts';
import type { RemovalTarget } from './removal-request.ts';

/** Minimal structural shape of one accumulated cursor-list page. */
type ListPage<TRow> = { rows: TRow[] };

/**
 * One cached variant of the list: a cursor list's accumulated pages, or a flat
 * array of rows (a list read whole, every page up front — the Users Team).
 */
type ListCache<TRow> = InfiniteData<ListPage<TRow>> | TRow[] | undefined;

/** The `pageIndex` a site in a flat-array variant carries. */
const FLAT = -1;

/**
 * Where one row sat in ONE cached list variant, so undo can put that row — and
 * nothing else — back. Point 4 below is why this is not a whole-cache snapshot.
 */
interface RowSite<TRow> {
  /** The cached variant this site was read from. */
  key: QueryKey;
  /** Index of the accumulated page the row was on; {@link FLAT} for a flat array. */
  pageIndex: number;
  /** The row as it was cached at schedule time. */
  row: TRow;
  /** Ids that followed the row on that page — the anchor undo re-inserts before. */
  followerIds: Set<string>;
}

const isPaged = <TRow>(data: ListCache<TRow>): data is InfiniteData<ListPage<TRow>> =>
  Boolean(data) &&
  !Array.isArray(data) &&
  Array.isArray((data as { pages?: unknown }).pages);

/** Drop one row from every accumulated page of a cursor list, or from a flat array. */
function withoutRow<TRow extends { id: string }>(
  old: ListCache<TRow>,
  id: string,
): ListCache<TRow> {
  const dropId = (rows: TRow[]) => rows.filter((row) => row.id !== id);
  if (Array.isArray(old)) return dropId(old);
  if (!isPaged(old)) return old;
  return {
    ...old,
    pages: old.pages.map((page) => ({ ...page, rows: dropId(page.rows) })),
  };
}

/** Where `id` sits in one array of rows, as a site of the variant `key`. */
function siteIn<TRow extends { id: string }>(
  key: QueryKey,
  rows: readonly TRow[],
  pageIndex: number,
  id: string,
): RowSite<TRow> | null {
  const row = rows.find((candidate) => candidate.id === id);
  if (!row) return null;
  return {
    key,
    pageIndex,
    row,
    followerIds: new Set(rows.slice(rows.indexOf(row) + 1).map((next) => next.id)),
  };
}

/** Record where `id` sits in every cached variant of the list, before removal. */
function sitesOf<TRow extends { id: string }>(
  entries: [QueryKey, ListCache<TRow>][],
  id: string,
): RowSite<TRow>[] {
  const sites: RowSite<TRow>[] = [];
  for (const [key, data] of entries) {
    if (Array.isArray(data)) {
      const site = siteIn(key, data, FLAT, id);
      if (site) sites.push(site);
      continue;
    }
    if (!isPaged(data)) continue;
    data.pages.forEach((page, pageIndex) => {
      if (!Array.isArray(page.rows)) return;
      const site = siteIn(key, page.rows, pageIndex, id);
      if (site) sites.push(site);
    });
  }
  return sites;
}

/** `rows` with the recorded row back before its nearest surviving follower; null when it is already there. */
function rowsWith<TRow extends { id: string }>(
  rows: readonly TRow[],
  site: RowSite<TRow>,
): TRow[] | null {
  // Idempotent — never duplicate a row the cache has already got back.
  if (rows.some((row) => row.id === site.row.id)) return null;
  const next = [...rows];
  const follower = next.findIndex((row) => site.followerIds.has(row.id));
  next.splice(follower === -1 ? next.length : follower, 0, site.row);
  return next;
}

/**
 * Put one recorded row back on its own page (or in its flat array), touching
 * no other row.
 *
 * It goes in just before its nearest surviving follower, so it lands where it
 * was even though the rows around it have since moved; when every follower has
 * gone (a refetch, or another removal still pending) it is appended instead.
 */
function withRow<TRow extends { id: string }>(
  old: ListCache<TRow>,
  site: RowSite<TRow>,
): ListCache<TRow> {
  // A variant the cache has since dropped stays dropped: returning `undefined`
  // makes `setQueryData` a no-op rather than resurrecting a whole stale list.
  if (site.pageIndex === FLAT) {
    return Array.isArray(old) ? (rowsWith(old, site) ?? old) : old;
  }
  if (!isPaged(old)) return old;
  const page = old.pages.at(site.pageIndex);
  if (!(page && Array.isArray(page.rows))) return old;
  const rows = rowsWith(page.rows, site);
  if (!rows) return old;
  return {
    ...old,
    pages: old.pages.map((candidate, index) =>
      index === site.pageIndex ? { ...candidate, rows } : candidate,
    ),
  };
}

/** A row that can be removed, with clinozy-be's times on it where the list has them. */
interface RemovableRow {
  id: string;
  updatedAt?: string;
  joinedAt?: string;
}

/** One confirmed removal: what goes ({@link RemovalTarget}) and what the toast says. */
export interface DeferredRowRemovalInput
  extends
    Omit<RemovalTarget, 'seen'>,
    Pick<
      RemovalSchedule,
      'pendingMessage' | 'committedMessage' | 'toastId' | 'delayMs' | 'afterRemoved'
    > {}

/**
 * Schedule a destructive row removal behind the shared undo toast — with the row
 * taken out of the list **immediately**.
 *
 * Four things this owns that the raw helper cannot (SET-7):
 *
 * 1. **The row leaves at schedule time, not at commit time.** The write is five or ten
 *    seconds away; patched only then, the toast said "Removing Sam…" while Sam sat in the
 *    table, untouched. The cached pages are patched here, and where the row sat is recorded
 *    so undo can put it back (point 4).
 * 2. **Undo and a refusal both restore the row**, from what is recorded here.
 * 3. **Unmount sends it; it never cancels.** The person confirmed the removal, so leaving the
 *    screen inside the undo window — another tab of the room, another room, Settings closed —
 *    ends the window, not the removal. It used to be cancelled ("Action cancelled"), and a
 *    person let go kept their access (bug 31). The removal lives in `pending-removals.ts`, not
 *    in this component, so its answer is still told and a refusal still puts the row back. A
 *    change of list — another clinic while the page stayed mounted — sends as well, and only
 *    ever under the token of the clinic it was confirmed in.
 *    **A leave is the exception to both: it outlives the screen and a change of list**, and
 *    keeps its full Undo window. Settings › Account raises it, and closing Settings must not
 *    cut the window short (bug 206). Skipping the list change is safe: the list only becomes
 *    another clinic's through a switch, and `switchToOrganization` sends every held removal
 *    first (`unsentWork.sendHeld`), under the clinic it was confirmed in. It is never orphaned:
 *    the page going sends it (`pagehide`), a sign-out sends it first (`unsentWork.sendHeld`),
 *    and a reload finishes it (`resume-removals.ts`).
 * 4. **Undo is keyed per row, not per cache.** Removals overlap, so each
 *    schedule records only where ITS row sat and restores only that row. A
 *    whole-cache snapshot cannot: B's is captured while A is already out, so
 *    replaying it re-applies a list in which A is missing, and A stays missing
 *    until the list refetches. Per-row restores commute — any undo order leaves
 *    every restored row in place.
 *
 * @param queryKey Prefix matching every cached variant of the list (params are
 *   part of the key, so a single removal must patch them all).
 */
export function useDeferredRowRemoval<TRow extends RemovableRow>(queryKey: QueryKey) {
  const queryClient = useQueryClient();
  /** The rows this screen scheduled; sending one already answered or undone does nothing. */
  const scheduled = useRef(new Set<string>());
  const sendScheduled = useCallback(() => {
    for (const rowId of scheduled.current) sendPendingRemoval(rowId);
    scheduled.current.clear();
  }, []);

  // Point 3: the owner goes away, or the list becomes another one.
  useEffect(() => sendScheduled, [sendScheduled]);
  const listHash = hashKey(queryKey);
  const scheduledIn = useRef(listHash);
  useEffect(() => {
    if (scheduledIn.current === listHash) return;
    scheduledIn.current = listHash;
    sendScheduled();
  }, [sendScheduled, listHash]);

  return useCallback(
    ({ id, kind, reason, note, ...messages }: DeferredRowRemovalInput) => {
      /*
       * RACE A — a second schedule for the SAME row must not leave two timers, so two DELETEs.
       * A double-click on Remove reaches this. The latest gesture wins: the live one is undone
       * (restoring the row) before its replacement is scheduled, and the user gets a full undo
       * window from the click they actually made. Once the first is on its way, it stands.
       */
      if (!makeWayForRemoval(id)) return;

      /*
       * RACE B — patch the cache only once nothing can overwrite it.
       *
       * The optimistic removal below is a plain `setQueriesData`. A list
       * refetch already in flight resolves AFTER it and writes the row back, so
       * the row reappears mid-undo-window — and if the user then does nothing,
       * the commit deletes a row that is visibly on screen. Cancelling first is
       * the documented TanStack pattern; a cancelled query never writes its
       * result. Not awaited (this callback is sync by contract) but not
       * swallowed either — a genuine failure is reported.
       */
      void queryClient.cancelQueries({ queryKey }).catch((error: unknown) => {
        reportError(error, { scope: 'deferred-row-removal.cancel-queries' });
      });

      const sites = sitesOf<TRow>(
        queryClient.getQueriesData<ListCache<TRow>>({ queryKey }),
        id,
      );
      queryClient.setQueriesData<ListCache<TRow>>({ queryKey }, (old) =>
        withoutRow(old, id),
      );

      const row = sites[0]?.row;
      const seen = row?.updatedAt
        ? { updatedAt: row.updatedAt, joinedAt: row.joinedAt ?? '' }
        : undefined;
      // A leave outlives its screen (point 3): it is not this screen's to send.
      if (kind !== 'leave') scheduled.current.add(id);
      holdRemovalBehindUndo(queryClient, {
        ...messages,
        target: { id, kind, reason, note, seen },
        organizationId: useOrganizationStore.getState().organizationId,
        restore: () => {
          for (const site of sites)
            queryClient.setQueryData<ListCache<TRow>>(site.key, (old) =>
              withRow(old, site),
            );
        },
        refresh: ({ readAgain }) => {
          void queryClient.invalidateQueries({
            queryKey,
            refetchType: readAgain ? 'active' : 'none',
          });
        },
      });
    },
    [queryClient, queryKey],
  );
}
