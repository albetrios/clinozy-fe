import type { Query } from '@tanstack/react-query';

import { queryClient } from '@/core/http/queryClient.ts';

/**
 * Whether a cached query belongs to `organizationId`.
 *
 * @remarks
 * Every organization-scoped key carries the organization's id as one of its parts —
 * `['app', 'patients', id, …]`, `['organization', id, …]`, `['billing', 'org', id, …]` (the key
 * convention in `TENANCY.PATTERNS.md`) — and an organization id (`org_…`) is never any other
 * part of a key. A key with no organization in it (me/context, the organization list, the
 * permission catalog) belongs to none.
 */
export function isOrganizationQuery(
  query: Pick<Query, 'queryKey'>,
  organizationId: string,
): boolean {
  return query.queryKey.includes(organizationId);
}

/**
 * Cancel every read of one organization that is still out — its answer, and any retry of it,
 * is then never written to the cache.
 *
 * @remarks
 * A workspace switch calls it: the token those reads carry is about to be retired, and a read
 * retried after the switch would go out with the next organization's token while its answer is
 * cached under this organization's key. A read with data keeps it (the fetch is reverted, not
 * the data). `null` (no organization) cancels nothing.
 */
export function cancelOrganizationQueries(organizationId: string | null): void {
  if (!organizationId) return;
  void queryClient.cancelQueries({
    predicate: (query) => isOrganizationQuery(query, organizationId),
  });
}

/**
 * Drop everything cached for one organization the member has left, so nothing read there is shown
 * again. A role that only changed keeps its screens: {@link rereadOrganizationQueries}.
 */
export function removeOrganizationQueries(organizationId: string): void {
  queryClient.removeQueries({
    predicate: (query) => isOrganizationQuery(query, organizationId),
  });
}

/**
 * How long what is on screen may stay without the server's answer under the new access. Past it
 * the data goes, whatever keeps the answer away: a slow server, a lost connection.
 */
const REREAD_DEADLINE_MS = 10_000;

/** Someone shows the query, or waits for its answer (a save's first step, a print). */
function isInUse(query: Query): boolean {
  return query.getObserversCount() > 0 || query.state.fetchStatus !== 'idle';
}

/** Ask the server again. A read already out is replaced: whoever waits for it gets the new answer. */
function readAfresh(query: Query): void {
  void query.cancel({ silent: true });
  // A failure is the query's own state, which its screen shows.
  void query.fetch().catch(() => undefined);
}

/**
 * Read one organization's queries again after the member lost a permission there: what nobody
 * shows goes at once, what is on screen keeps its data until the server has answered for it — so
 * a form that waits for its data stays open, with everything typed in it.
 *
 * @remarks
 * Nothing read under the old access is trusted, and nothing of it outlives the re-read:
 *
 * - An answer counts only when it was asked for after the change: a read that was already out is
 *   replaced, and data a mutation writes (`setQueryData`) confirms nothing.
 * - A read that fails — refused, or for any other reason — loses its data with its answer. One
 *   without an answer after {@link REREAD_DEADLINE_MS} (slow, offline, cancelled) loses it then,
 *   and is asked for again.
 * - A query whose gate closed (`enabled`) is not asked for: it loses its data once React has given
 *   the new permissions to the screen. One whose screen closes meanwhile is removed.
 *
 * Every call follows its own queries to the end, so a second change during a re-read never gives
 * the first one's data more time.
 *
 * @param mayRead Whether the tab's token still speaks for this organization: after a switch
 * nothing is asked for under its keys.
 */
export function rereadOrganizationQueries(
  organizationId: string,
  mayRead: () => boolean,
): void {
  const cache = queryClient.getQueryCache();
  /** Still holding what was read under the old access. */
  const unconfirmed = new Set<Query>();
  for (const query of cache.findAll({
    predicate: (candidate) => isOrganizationQuery(candidate, organizationId),
  })) {
    if (isInUse(query)) unconfirmed.add(query);
    else cache.remove(query);
  }
  if (unconfirmed.size === 0) return;

  /** The query's data goes; who still shows it or waits for it gets a fresh read. */
  const startOver = (query: Query) => {
    unconfirmed.delete(query);
    if (!isInUse(query)) {
      cache.remove(query);
      return;
    }
    const asks = query.isActive() || query.state.fetchStatus !== 'idle';
    query.reset();
    if (asks && mayRead()) void query.fetch().catch(() => undefined);
  };

  const finish = () => {
    clearTimeout(deadline);
    stopListening();
  };
  let stopListening: () => void = () => undefined;
  const deadline = setTimeout(() => {
    for (const query of unconfirmed) startOver(query);
    finish();
  }, REREAD_DEADLINE_MS);

  // In a task of its own: by then React has applied the new permissions, so a query the member
  // may no longer read is disabled and is not asked for.
  setTimeout(() => {
    stopListening = cache.subscribe((event) => {
      const { query } = event;
      if (!unconfirmed.has(query)) return;
      if (event.type === 'removed') unconfirmed.delete(query);
      else if (event.type === 'updated') {
        const { action } = event;
        if (action.type === 'success' && !action.manual) unconfirmed.delete(query);
        else if (action.type === 'error') {
          unconfirmed.delete(query);
          // The error stays, for the screen to say why there is nothing.
          query.setState({ data: undefined });
        }
      } else if (event.type === 'observerRemoved') {
        // Later: a component that only re-subscribes is back by then.
        setTimeout(() => {
          if (unconfirmed.has(query) && query.getObserversCount() === 0) startOver(query);
        });
      }
      if (unconfirmed.size === 0) finish();
    });
    for (const query of [...unconfirmed]) {
      if (query.isActive() || query.state.fetchStatus !== 'idle') {
        if (mayRead()) readAfresh(query);
      } else startOver(query);
    }
    if (unconfirmed.size === 0) finish();
  });
}
