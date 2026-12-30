import { ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { notify } from '@/shared/notify/index.ts';

import { lostOrganization } from './lost-organization.ts';
import { refetchMyOrganizations } from './organization-membership.ts';
import { renewSessionAfterLeaving } from './switch.ts';

/** One toast for the clinic that was lost, however often "Go home" is pressed. */
const LOST_ORGANIZATION_TOAST_ID = 'organization-lost';

/** Said once the clinic that was deleted, or that the person was removed from, is left. */
const ORGANIZATION_LOST_KEY = 'route.organizationLost';

/**
 * The leaving itself, loaded only once a clinic is lost — nearly nobody's first paint needs it.
 * Callers go through `leaveLostOrganization` (`lost-organization.ts`), which says what it does.
 */
export async function renewIfLost(): Promise<void> {
  await refetchMyOrganizations();
  const lost = lostOrganization();
  if (!lost) return;
  // A switch the person started meanwhile has taken the session on: it says where they are.
  if (!(await renewSessionAfterLeaving())) return;
  notify.info(i18n.t(ORGANIZATION_LOST_KEY, { ns: ERRORS_NS, name: lost.name }), {
    id: LOST_ORGANIZATION_TOAST_ID,
  });
}
