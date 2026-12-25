import { platformConfig } from '@/core/config/env.ts';
import { queryClient } from '@/core/http/queryClient.ts';
import { branchQueryKeys, fetchActiveBranches } from '@/shared/api/app/branches-api.ts';
import { getAccessToken, organizationClaimOf } from '@/shared/auth/token.ts';
import { ensureMyInvitations } from '@/shared/tenancy/my-invitations.ts';

/** As long as `useBranches` keeps the answer fresh, so the mounted hook reads this entry. */
const BRANCHES_FRESH_FOR_MS = 5 * 60_000;

/**
 * Start the organization shell's first read while its chunks download: the clinic's open
 * branches, which the header picker, the account menu and the notices wait on.
 *
 * @remarks
 * Same key and fetcher as `useBranches`, so the mounted hook reads this entry instead of asking
 * again. Called from the shell route's loader, after the guards have set the active clinic, and
 * by a sign-in for the clinic its token names ({@link startSignInReads}) — so it only reads with
 * a session. A failure is left to the hook, which owns the retry. Its own chunk: `routeTree.tsx`
 * is the entry chunk, and the fetcher's schema must not ride in it.
 */
export function prefetchShellData(organizationId: string): Promise<void> {
  // `query`, not the deprecated `prefetchQuery`; its rejection is swallowed the
  // way `prefetchQuery` swallowed it, so a failed warm-up never fails the loader.
  return queryClient
    .query({
      queryKey: branchQueryKeys.active(organizationId),
      queryFn: fetchActiveBranches,
      staleTime: BRANCHES_FRESH_FOR_MS,
      meta: { notifyOnError: false },
    })
    .then(
      () => undefined,
      () => undefined,
    );
}

/**
 * Send what a sign-in lands on beside me/context, not after it: the pending invitations, which
 * `/` waits on to choose the landing page, and the branches of the clinic the token names.
 *
 * @remarks
 * - **Why:** each of the two waited for the answer before it, so a sign-in far from the server
 *   paid two more round trips. Neither reads another answer: the token names the clinic.
 * - **How:** the same query keys as the later readers, which join the request in flight or read
 *   its answer. A failure is left to them.
 * - A deployment set to have no clinics has no invitations to read (`countLandingInvitations`).
 * - Nothing once another token is in place (this chunk can arrive after the session it was asked
 *   for): one person's answers must never be cached for the next.
 */
export async function startSignInReads(accessToken: string): Promise<void> {
  if (getAccessToken() !== accessToken) return;
  if (platformConfig.deploymentOverrides.teamOrganizations === false) return;
  const organizationId = organizationClaimOf(accessToken);
  await Promise.allSettled([
    ensureMyInvitations(),
    organizationId === null ? undefined : prefetchShellData(organizationId),
  ]);
}
