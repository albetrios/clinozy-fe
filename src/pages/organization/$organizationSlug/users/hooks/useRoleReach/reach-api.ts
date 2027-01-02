import { z } from 'zod';

import { api } from '@/core/http/api.ts';
import { toOrganizationPermissions } from '@/shared/api/my-permissions-api.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';

const memberPermissionsWire = z.object({ permission_codes: z.array(z.string()) });

/**
 * One member's codes — the union of every role they hold, the very set clinozy-be's role ordering
 * checks (`GET …/memberships/:membership_id/permissions`, `membership:read` only). Every code as
 * clinozy-be sends it — a code this build does not know stays in, so the reach counts it as beyond
 * the viewer (whose own codes hold only known ones) instead of dropping it.
 */
export async function fetchMemberCodes(membershipId: string): Promise<string[]> {
  const response = await api.get(
    '/tenancy/organization/memberships/{membership_id}/permissions',
    { params: { membership_id: membershipId } },
  );
  // Only the codes this build knows, as the viewer's own (`toOrganizationPermissions`) and a
  // role's (`getRolePermissions`) are: compared on the same footing. A code clinozy-be added
  // before this build learnt it (the server ships first) would otherwise count as beyond every
  // viewer — the owner included — and lock them out of members the server lets them manage; the
  // server still refuses any change beyond the viewer's real reach.
  return toOrganizationPermissions(
    memberPermissionsWire.parse(response.data).permission_codes,
  );
}

/**
 * A member's codes — under the `members` prefix, so every member write reads them again (a role
 * write changes them too; the server's answer stays the last word).
 */
export const memberCodesKey = (organizationId: string | null, membershipId: string) =>
  [...orgQueryKeys.members(organizationId), 'reach-codes', membershipId] as const;
