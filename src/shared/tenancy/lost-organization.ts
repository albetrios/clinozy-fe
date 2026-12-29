import { queryClient } from '@/core/http/queryClient.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { notify } from '@/shared/notify/index.ts';

import {
  type MeContext,
  meContextQueryKey,
  type OrganizationSummary,
} from './me-context.ts';
import { myOrganizationsQueryKey } from './my-organization-summaries.ts';
import { refetchMyOrganizations } from './organization-membership.ts';
import { renewSessionAfterLeaving } from './switch.ts';

/** One toast for the clinic that was lost, however often "Go home" is pressed. */
const LOST_ORGANIZATION_TOAST_ID = 'organization-lost';

/**
 * The clinic the cached me/context still names although the person's own list, as last read,
 * no longer has it — deleted, or the person was removed from it; `null` when there is none.
 *
 * @remarks
 * It reads the two caches only, so asking costs nothing: a refused read
 * (`organization-access.ts`) or an unknown slug (`findMembershipBySlug`) has read the list
 * afresh by the time a clinic is lost. A suspended clinic stays in the list, and so does the
 * live clinic a wrong link was opened in — neither is lost.
 */
export function lostOrganization(): OrganizationSummary | null {
  const active =
    queryClient.getQueryData<MeContext>(meContextQueryKey)?.activeOrganization;
  const mine = queryClient.getQueryData<OrganizationSummary[]>(myOrganizationsQueryKey);
  if (active?.type !== 'TEAM' || !mine) return null;
  return mine.some((organization) => organization.id === active.id) ? null : active;
}

let leaving: Promise<void> | null = null;

/**
 * Leave the {@link lostOrganization}: ask clinozy-be where the person belongs now, and say so.
 * Nothing happens when no clinic is lost.
 *
 * @remarks
 * - **The list first, over the network.** A clinic made or joined a moment ago can be missing from
 *   the cached list, so only the fresh one decides. It is also what fails when there is no internet:
 *   the caller then says so and nothing has been dropped, so pressing again tries again.
 * - **Then the leaver's own renewal** (`renewSessionAfterLeaving`): the token moves to the next
 *   clinic clinozy-be picks — or to none — and the session context is read again, so `/` resolves
 *   as at any sign-in.
 * - **One at a time.** A second press joins the first: one renewal, one toast.
 */
export function leaveLostOrganization(): Promise<void> {
  leaving ??= renewIfLost().finally(() => {
    leaving = null;
  });
  return leaving;
}

async function renewIfLost(): Promise<void> {
  if (!lostOrganization()) return;
  await refetchMyOrganizations();
  const lost = lostOrganization();
  if (!lost) return;
  // A switch the person started meanwhile has taken the session on: it says where they are.
  if (!(await renewSessionAfterLeaving())) return;
  notify.info(
    i18n.t(ERRORS_KEYS.route.organizationLost, { ns: ERRORS_NS, name: lost.name }),
    { id: LOST_ORGANIZATION_TOAST_ID },
  );
}
