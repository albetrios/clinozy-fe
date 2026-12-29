import { z } from 'zod';

import { API_BASE_PATH } from '@/core/config/constants.ts';
import { apiClient } from '@/core/http/fetch-client.ts';
import { queryClient } from '@/core/http/queryClient.ts';
import { ANALYTICS_EVENTS } from '@/shared/analytics/analytics.constants.ts';
import { captureAnalyticsEvent } from '@/shared/analytics/capture.ts';
import { scheduleTokenRefresh } from '@/shared/auth/refresh-timer.ts';
import { refreshAccessToken, settleInFlightRefresh } from '@/shared/auth/service.ts';
import { getAccessToken, setAccessToken } from '@/shared/auth/token.ts';

import {
  type GlobalRole,
  type MeContext,
  meContextQueryKey,
  type OrganizationSummary,
  organizationWire,
  toOrganization,
} from './me-context.ts';
import { deriveOrgContext, getActiveOrganizationId } from './organization-context.ts';
import {
  cancelOrganizationQueries,
  removeOrganizationQueries,
} from './organization-queries.ts';
import { hydrateSessionContext, invalidateSessionContext } from './session-context.ts';
import { atMost, unsentWork } from './unsent-work.ts';

const switchWire = z.object({
  access_token: z.string().min(1),
  active_organization: organizationWire.nullable(),
  my_permissions: z.array(z.string()),
  global_role: z.enum(['super_admin', 'user']).nullable(),
});

function applyActiveOrg(
  active: OrganizationSummary | null,
  permissions: string[],
  globalRole: GlobalRole | null,
): MeContext | undefined {
  const next = queryClient.setQueryData<MeContext>(meContextQueryKey, (prev) =>
    prev
      ? {
          ...prev,
          activeOrganization: active,
          myPermissions: permissions,
          globalRole: globalRole ?? prev.globalRole,
        }
      : prev,
  );
  return next;
}

/**
 * Monotonic switch generation. Switching re-mints the GLOBAL access token, and
 * switches can overlap — rapid org navigation (the URL guard) or a fast
 * double-click in the switcher fire two `/auth/switch-*` POSTs whose round-trips
 * interleave. Without a guard the LAST response to resolve wins the token
 * regardless of which org the user actually ended on, so a superseded switch
 * resolving late could leave the token pointing at the previous tenant while the
 * URL/store say the new one — org-B-keyed queries would then fetch with org A's
 * token (cross-tenant data confusion). Only the latest-initiated switch may
 * apply its token + context; stale ones are dropped.
 */
let switchGeneration = 0;

/** How long a switch waits for removals and messages still being sent in the workspace being left. */
const UNSENT_WORK_WAIT_MS = 10_000;

/** The organization the latest switch still in flight is moving to; `null` when none is. */
let switchTarget: string | null = null;

/**
 * The latest switch to an organization until it is answered. A second caller for the same
 * organization gets this answer: a switch of its own would supersede the first, whose caller then
 * went on with the token of the workspace being left.
 */
let openSwitch: Promise<MeContext | undefined> | null = null;

/**
 * The organization a switch still in flight is moving to, or `null` when none is.
 *
 * @remarks
 * me/context names the organization the token carries, and it moves only once a switch has
 * landed. While one is out it still names the workspace being left, so the URL guard asks this
 * too: a navigation back to that workspace before the switch answers must switch again, or the
 * switch landing afterwards would put the token on a clinic the URL no longer shows.
 */
export function switchInFlightTo(): string | null {
  return switchTarget;
}

/**
 * Cancel what the workspace being left still has out, unless it is the one being entered.
 *
 * @remarks
 * The org store names the workspace being left until the switch lands (`deriveOrgContext`
 * below), so its reads are the ones keyed to the token about to be retired.
 */
function cancelReadsOfWorkspaceLeft(target: string | null): void {
  const leaving = getActiveOrganizationId();
  if (leaving !== target) cancelOrganizationQueries(leaving);
}

async function liveSwitch(
  path: string,
  body: Record<string, unknown>,
  target: string | null,
): Promise<MeContext | undefined> {
  switchGeneration += 1;
  const generation = switchGeneration;
  const wasSignedIn = getAccessToken() !== null;
  switchTarget = target;
  openSwitch = null;
  // Reads of the workspace being left that are still out would land, or be retried, around a
  // token that is about to be retired.
  cancelReadsOfWorkspaceLeft(target);
  try {
    // A removal still behind its Undo, and a message still being sent, belong to the workspace
    // being left: let them go out under its token.
    unsentWork.hurry?.();
    const held = unsentWork.sendHeld?.();
    if (held) await atMost(held, UNSENT_WORK_WAIT_MS);
    await unsentWork.settle?.(UNSENT_WORK_WAIT_MS);
    if (generation !== switchGeneration) return undefined;
    // A refresh answered after the switch would put back a token for the workspace being left.
    await settleInFlightRefresh();
    if (generation !== switchGeneration) return undefined;
    const res = await apiClient.post<unknown>(`${API_BASE_PATH}${path}`, body);
    // A newer switch superseded this one while the POST was in flight — discard
    // its token + context so it cannot clobber the active org.
    if (generation !== switchGeneration) return undefined;
    // The session ended while the POST was out: its answer must not put a token back.
    if (wasSignedIn && getAccessToken() === null) return undefined;
    const wire = switchWire.parse(res.data);
    // Again at the token flip, in the same task as it: a read the workspace being left started
    // while the POST was out must not be retried with the new token and cached under its key.
    cancelReadsOfWorkspaceLeft(target);
    // me/context carries no organization in its key: read under the old token, its late answer would
    // name the workspace being left in the cache, over the one applied below.
    void queryClient.cancelQueries({ queryKey: meContextQueryKey });
    setAccessToken(wire.access_token);
    scheduleTokenRefresh();
    return applyActiveOrg(
      wire.active_organization ? toOrganization(wire.active_organization) : null,
      wire.my_permissions,
      wire.global_role,
    );
  } finally {
    if (generation === switchGeneration) {
      switchTarget = null;
      openSwitch = null;
    }
  }
}

/**
 * Org isolation is now structural: every org-scoped query key carries the
 * active organization id (`['organization', orgId, …]`, `['org', orgId, …]`,
 * `['billing', 'org', orgId, …]`), so two tenants can never share a cache
 * entry and there is nothing to purge on a switch. Dropping the old
 * `removeQueries` purge also makes switching *back* to a recently-visited org
 * instant — its cache is served immediately and `staleTime` governs any
 * background refetch, instead of forcing a cold reload every time. Access is
 * still re-validated on entry: the org guard awaits this switch before the
 * route renders AND before the org store names the organization, so no cached
 * view shows until clinozy-be has accepted it and no key of the new
 * organization exists while the token still carries the old one; a membership
 * revoked since the cached list was fetched is refused here and answered with
 * the non-member 404 (`switchOrNotFound` in route-guards.ts). What the
 * workspace being left still has out is cancelled at the start and again at
 * the token flip (`cancelReadsOfWorkspaceLeft`), so none of it is cached under
 * its key with the new token. A call for the organization the latest open switch is already
 * moving to joins it: one request, one answer for both.
 */
export function switchToOrganization(
  organizationId: string,
): Promise<MeContext | undefined> {
  if (openSwitch && switchTarget === organizationId) return openSwitch;
  // `liveSwitch` clears `openSwitch` as it starts, before this assignment.
  openSwitch = startSwitchToOrganization(organizationId);
  return openSwitch;
}

async function startSwitchToOrganization(
  organizationId: string,
): Promise<MeContext | undefined> {
  const result = await liveSwitch(
    '/auth/switch-to-organization',
    { organization_id: organizationId },
    organizationId,
  );
  if (result) {
    deriveOrgContext(result);
    captureAnalyticsEvent(ANALYTICS_EVENTS.organizationSwitched, {
      target_organization_id: organizationId,
      target_type: result.activeOrganization?.type ?? null,
      switch_target: 'organization',
    });
  }
  return result;
}

export async function switchToPersonal(): Promise<MeContext | undefined> {
  // `POST /auth/switch-to-personal` resolves the personal org from the token and
  // 404s when the caller has none — a real, reachable state even when personal
  // orgs are *enabled* for the deployment: clinozy-be provisions the personal org
  // best-effort at first verification, so a failed/skipped provision leaves the
  // user permanently flag-on-but-org-missing. me/context models exactly this as
  // `personalOrganizationId: null`. Gate on that concrete id (not the deployment
  // flag) so we never fire a switch we know will 404; callers treat `undefined`
  // as "no personal workspace to switch to".
  const cached = queryClient.getQueryData<MeContext>(meContextQueryKey);
  if (cached && !cached.personalOrganizationId) return undefined;

  const result = await liveSwitch(
    '/auth/switch-to-personal',
    {},
    cached?.personalOrganizationId ?? null,
  );
  if (result) {
    deriveOrgContext(result);
    captureAnalyticsEvent(ANALYTICS_EVENTS.organizationSwitched, {
      target_type: result.activeOrganization?.type ?? 'PERSONAL',
      switch_target: 'personal',
    });
  }
  return result;
}

/**
 * Move the session off the clinic the person just left — the one the token still carries — onto
 * the next one clinozy-be picks.
 *
 * @remarks
 * - **Why a refresh:** `GET /auth/me/context` answers 404 on the left workspace's `org` claim, so
 *   `/` would land on a 404. `POST /auth/refresh` re-checks the session's workspace and falls
 *   back to the next one (pinned → last switched → newest team → none). {@link refreshAccessToken}
 *   is the one path to it.
 * - **The order, each step for the one after it:**
 *   1. Cancel what the workspace left still has out. The store names it until the session context
 *      is read again, and a read retried after the refresh would go out with the next workspace's
 *      token while its answer is cached under the left one's key — the switch's own rule
 *      (`cancelReadsOfWorkspaceLeft`). Again once the token has moved, for reads that were
 *      answered 401 and retried with it.
 *   2. Drop the cached session context: the refresh switches back to the organization the cached
 *      context names, which here is the one just left.
 *   3. Let a refresh already in flight settle first — {@link refreshAccessToken} would join it, and
 *      one sent before the leave landed can mint a token for the workspace left.
 *   4. Read the session context with the new token ({@link hydrateSessionContext}), which moves
 *      the store onto the next workspace — as a switch's answer does — so a read started from
 *      here on (a live poll, a refetch on focus) is keyed to the workspace its token carries, and
 *      `/` resolves from the cache. Then drop what is cached under the left workspace: a read
 *      keyed to it while the context was out went with the new token, and the member no longer
 *      holds the access it was read under (`removeOrganizationQueries`, as `organization-access.ts`
 *      does for an ended membership).
 * - **A renewal that fails** — the refresh or the context read — hands the tab to a full load of
 *   `/`, whose boot refresh does the same move, and never settles: the caller's close, navigation
 *   and toast belong to a tab that is going away.
 * - **A person who has moved on** — a switch under way or landed since — keeps the workspace they
 *   chose: the session is the switch's, and this leaves it alone.
 *
 * @param left - The workspace left; the one the tab is in when omitted.
 * @returns Whether the session moved on here; `false` when a switch had taken it over.
 */
export async function renewSessionAfterLeaving(
  left: string | null = getActiveOrganizationId(),
): Promise<boolean> {
  if (switchTarget !== null || getActiveOrganizationId() !== left) return false;
  const generation = switchGeneration;
  const isSuperseded = () => generation !== switchGeneration;
  cancelOrganizationQueries(left);
  invalidateSessionContext();
  try {
    await settleInFlightRefresh();
    if (isSuperseded()) return false;
    await refreshAccessToken();
    if (isSuperseded()) return false;
    cancelOrganizationQueries(left);
    await hydrateSessionContext(() => !isSuperseded());
  } catch {
    if (isSuperseded()) return false;
    window.location.assign('/');
    return new Promise<never>(() => undefined);
  }
  if (left) removeOrganizationQueries(left);
  return !isSuperseded();
}
