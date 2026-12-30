import { hashKey } from '@tanstack/react-query';

import { onOrganizationAccessRefused, queryClient } from '@/core/http/queryClient.ts';
import { toOrganizationPermissions } from '@/shared/api/my-permissions-api.ts';
import { getAccessToken } from '@/shared/auth/token.ts';
import { isClientRefusal, isHttpError } from '@/shared/errors/HttpError.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { lostOrganization } from './lost-organization.ts';
import { fetchMeContext, type MeContext, meContextQueryKey } from './me-context.ts';
import {
  fetchMyOrganizationSummaries,
  myOrganizationsQueryKey,
} from './my-organization-summaries.ts';
import { deriveOrgContext, getActiveOrganizationId } from './organization-context.ts';
import {
  isOrganizationQuery,
  removeOrganizationQueries,
  rereadOrganizationQueries,
} from './organization-queries.ts';
import { hydrateSessionContext } from './session-context.ts';
import { switchInFlightTo } from './switch.ts';

/**
 * How long after one check a further refusal for the same clinic is left alone. A role that
 * never held a permission keeps being refused for it (a poll, a panel that asks anyway) — each
 * refusal must not cost two reads.
 */
const RECHECK_AFTER_MS = 30_000;

/**
 * How often a visible tab reads the caller's own access again: nothing tells a tab that a role was
 * changed elsewhere (clinozy-be has no realtime channel).
 */
const READ_EVERY_MS = 60_000;

/**
 * An access read this recently is not read again when the tab is shown. Long enough that moving
 * between several tabs stays inside clinozy-be's per-person limit on this read.
 */
const FRESH_FOR_MS = 30_000;

const meContextHash = hashKey(meContextQueryKey);

let checking = false;
let lastChecked: { organizationId: string; at: number } | null = null;

/** A permission set as text, order-free, to compare two of them. */
function asText(permissions: readonly string[]): string {
  return [...permissions].sort((left, right) => left.localeCompare(right)).join(',');
}

/** The permission set the store holds, to compare before and after a re-read. */
function heldPermissions(): string {
  return asText(useOrganizationStore.getState().permissions);
}

/**
 * Take the permissions a fresh me/context names for the clinic on screen, when they are not
 * the ones held. An answer for another clinic, or one landing during a switch, is left to
 * the switch.
 */
async function followContext(
  context: MeContext,
  revalidate: () => unknown,
): Promise<void> {
  const organizationId = getActiveOrganizationId();
  if (!organizationId || switchInFlightTo() !== null) return;
  if (context.activeOrganization?.id !== organizationId) return;
  const fresh = asText(toOrganizationPermissions(context.myPermissions));
  if (fresh === heldPermissions()) return;
  const held = new Set(toOrganizationPermissions(context.myPermissions));
  const lostSome = useOrganizationStore
    .getState()
    .permissions.some((permission) => !held.has(permission));
  deriveOrgContext(context);
  // Either way what is on screen stays while it is read again, so nothing the member is typing
  // closes. After a loss only until the server has answered: what it refuses goes.
  if (lostSome) {
    rereadOrganizationQueries(
      organizationId,
      () => getActiveOrganizationId() === organizationId && switchInFlightTo() === null,
    );
  } else {
    void queryClient.invalidateQueries({
      predicate: (query) => isOrganizationQuery(query, organizationId),
    });
  }
  await revalidate();
}

/**
 * Read me/context again, silently, unless the tab is hidden, signed out, or it was read a moment
 * ago. Signed out is asked of the token, not of the organization: the store names a placeholder
 * one from boot on (`resolveOrganizationFromSubdomain`), and the refusal of a signed-out read
 * ends the "session" — a reload of `/login` that loses what was typed there.
 */
function readAccessAgain(onClinicRefused: () => void): void {
  if (document.visibilityState !== 'visible' || getAccessToken() === null) return;
  const organizationId = getActiveOrganizationId();
  if (!organizationId || switchInFlightTo() !== null) return;
  // Known to be gone already: its 404 page waits for "Go home", and asking again changes nothing.
  if (lostOrganization()) return;
  void queryClient
    .query({
      queryKey: meContextQueryKey,
      queryFn: fetchMeContext,
      staleTime: FRESH_FOR_MS,
      meta: { notifyOnError: false },
    })
    .catch((error: unknown) => {
      // clinozy-be answers 404 for a clinic that is gone or that the caller was removed from.
      // Anything else missed (offline, a throttle): the next read, or the next 403, tells.
      const isClinicRefused = isHttpError(error) && error.status === 404;
      if (isClinicRefused && getActiveOrganizationId() === organizationId) {
        onClinicRefused();
      }
    });
}

/**
 * Read me/context and the membership list again. Changed permissions are followed as the fresh
 * me/context lands ({@link followContext}); an ended membership drops all that was read in the
 * clinic and runs the guards again.
 */
async function recheckAccess(
  organizationId: string,
  revalidate: () => unknown,
): Promise<void> {
  const [context, memberships] = await Promise.all([
    // Seeds me/context and the store — the permissions every gated control reads.
    // Dropped when a switch moved the tab on meanwhile: its answer is about the clinic left.
    hydrateSessionContext(
      () => getActiveOrganizationId() === organizationId && switchInFlightTo() === null,
    ).catch((error: unknown) => {
      // clinozy-be refuses me/context for a clinic the caller no longer belongs to.
      if (isClientRefusal(error)) return null;
      throw error;
    }),
    // Fresh, whatever the cache holds: the list a guard trusts is the one being questioned.
    queryClient.query({
      queryKey: myOrganizationsQueryKey,
      queryFn: fetchMyOrganizationSummaries,
      staleTime: 0,
    }),
  ]);
  const stillMember =
    context?.activeOrganization?.id === organizationId &&
    memberships.some((organization) => organization.id === organizationId);
  if (stillMember) return;
  // What the ended membership read must not be shown again.
  removeOrganizationQueries(organizationId);
  await revalidate();
}

/**
 * Follow clinozy-be's word on the caller's access to the active clinic.
 *
 * @remarks
 * A role downgraded or a membership ended elsewhere leaves this tab with a permission set and a
 * cache read under the old access: patient files stayed on screen, served from cache for the
 * stale time, after the member could no longer open them (E-3). The first sign is a 403 that
 * questions the access itself (`missing_permission`, `not_a_member` —
 * `isOrganizationAccessRefusal`). On one, this reads me/context and the membership list again;
 * when the access changed, it calls `revalidate` — the route guards, which 404 a clinic the user
 * left and send a room the role no longer opens to `/unauthorized`. An ended membership drops all
 * of that clinic's cached queries; a lost permission drops what nobody shows and reads what is on
 * screen again in place (`rereadOrganizationQueries`), so an open form keeps what was typed. A 403 the role always had changes nothing and costs nothing more for
 * {@link RECHECK_AFTER_MS}. One check at a time.
 *
 * A role changed elsewhere may bring no 403 at all — a promotion never does, and the
 * old menu then stayed until a reload. So every fresh me/context, whoever read it,
 * is followed too, and a visible tab reads one each {@link READ_EVERY_MS} and when it is shown
 * again. That read refused with a 404 — the clinic is gone, or the caller is — is checked like
 * a 403. Changed permissions reach the store, with the same re-read and guards as above; equal ones
 * change nothing.
 *
 * @returns A function that stops following.
 */
export function startOrganizationAccessFollow({
  revalidate,
}: {
  revalidate: () => unknown;
}): () => void {
  const stopFollowingContext = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    if (event.query.queryHash !== meContextHash) return;
    const context = event.query.state.data as MeContext | undefined;
    if (context) void followContext(context, revalidate).catch(() => undefined);
  });
  const recheck = () => {
    const organizationId = getActiveOrganizationId();
    if (!organizationId || checking) return;
    const now = Date.now();
    if (
      lastChecked?.organizationId === organizationId &&
      now - lastChecked.at < RECHECK_AFTER_MS
    ) {
      return;
    }
    lastChecked = { organizationId, at: now };
    checking = true;
    void recheckAccess(organizationId, revalidate)
      .catch(() => undefined)
      .finally(() => {
        checking = false;
      });
  };
  const readAgain = () => readAccessAgain(recheck);
  const timer = setInterval(readAgain, READ_EVERY_MS);
  document.addEventListener('visibilitychange', readAgain);
  const stopFollowingRefusals = onOrganizationAccessRefused(recheck);
  return () => {
    stopFollowingRefusals();
    stopFollowingContext();
    clearInterval(timer);
    document.removeEventListener('visibilitychange', readAgain);
  };
}

/** Test-only: forget the last check. */
export function resetOrganizationAccessFollowForTests(): void {
  checking = false;
  lastChecked = null;
}
