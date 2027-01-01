import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import { getRolePermissions } from '@/shared/api/organization-api.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { fetchMemberCodes, memberCodesKey } from './reach-api.ts';

/** The member fields the reach reads. */
export type ReachMember = Pick<
  TeamMember,
  'membershipId' | 'roleIds' | 'isOwner' | 'isSelf'
>;

/** Which roles the viewer may give, and which people they may manage. */
export interface RoleReach {
  /**
   * The answer is known: the viewer's codes, every asked role's codes (with `role:read`) and the
   * opened member's codes (without it) have answered — a read that failed is known too, as out of
   * reach.
   */
  resolved: boolean;
  /** The viewer holds every code the role grants (needs `role:read`, as the role picker does). */
  canGiveRole: (roleId: string) => boolean;
  /**
   * The viewer may edit or delete this person: never someone else's owner row; always their own
   * row (they hold their own codes); else they hold every code the person's roles grant.
   * `undefined` — not known yet: without `role:read` a member's codes are read only when asked
   * (the opened drawer, or {@link RoleReach.confirmManage}).
   */
  canManageMember: (member: ReachMember) => boolean | undefined;
  /**
   * The answer for a person, reading their codes first when they are not known yet — for a Delete
   * offered before the check. Rejects when the read fails.
   */
  confirmManage: (member: ReachMember) => Promise<boolean>;
}

/**
 * Whether every role's codes are held — clinozy-be's role ordering (`assertCallerCanGrantRoles`,
 * `assertCallerHoldsMemberPermissions`): the caller must hold each code a role grants, for a role
 * they give and for every role of a member they edit or delete. A role whose codes are unknown
 * (still loading, unreadable) is out of reach: fail closed.
 */
export function rolesWithinReach(
  roleIds: readonly string[],
  codesOf: (roleId: string) => readonly string[] | undefined,
  holds: (code: string) => boolean,
): boolean {
  return roleIds.every((roleId) => codesOf(roleId)?.every(holds) ?? false);
}

/** What the rule says before any code is compared: your own row yes, someone else's owner no. */
const fixedAnswer = (member: ReachMember): boolean | undefined => {
  if (member.isSelf) return true;
  if (member.isOwner) return false;
  return undefined;
};

/**
 * The Team's role ordering in the browser (iteration 19 #174): the viewer's own codes
 * (`useAppAccess().canCode`, Roles & access's `canGive`) held against a role's codes — read once
 * under the same key as the drawer's "Gets access to" — or, without `role:read`, against a
 * member's own codes (`GET …/memberships/:id/permissions`, `membership:read`), read only for the
 * `opened` member and on {@link RoleReach.confirmManage}, never one request per row. The server
 * keeps the rule; this only stops the screen from offering what it would refuse. While codes load,
 * nothing is within reach.
 */
export function useRoleReach(
  roleIds: readonly string[],
  opened: ReachMember | null = null,
): RoleReach {
  const access = useAppAccess();
  const queryClient = useQueryClient();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const canReadRoles = access.isResolved && access.canCode('role:read');
  const unique = useMemo(() => [...new Set(roleIds)], [roleIds]);

  const reads = useQueries({
    queries: unique.map((roleId) => ({
      queryKey: orgQueryKeys.rolePermissions(organizationId, roleId),
      queryFn: () => getRolePermissions(roleId),
      enabled: canReadRoles,
    })),
    combine: (results) => ({
      codes: new Map(
        results.flatMap((result, index) => {
          const roleId = unique[index];
          return roleId !== undefined && result.data !== undefined
            ? [[roleId, result.data as readonly string[]] as const]
            : [];
        }),
      ),
      settled: results.every((result) => result.data !== undefined || result.isError),
    }),
  });

  const memberRead = (membershipId: string) => ({
    queryKey: memberCodesKey(organizationId, membershipId),
    queryFn: () => fetchMemberCodes(membershipId),
  });
  const readsOpened =
    access.isResolved &&
    !canReadRoles &&
    opened !== null &&
    fixedAnswer(opened) === undefined;
  const openedRead = useQuery({
    ...memberRead(opened?.membershipId ?? ''),
    enabled: readsOpened,
  });

  const holds = (code: string) => access.isResolved && access.canCode(code);
  const codesOf = (roleId: string) =>
    canReadRoles ? reads.codes.get(roleId) : undefined;

  const canManageMember = (member: ReachMember): boolean | undefined => {
    const fixed = fixedAnswer(member);
    if (fixed !== undefined) return fixed;
    if (!access.isResolved) return false;
    if (canReadRoles) return rolesWithinReach(member.roleIds, codesOf, holds);
    const { queryKey } = memberRead(member.membershipId);
    const codes = queryClient.getQueryData<string[]>(queryKey);
    if (codes) return codes.every(holds);
    return queryClient.getQueryState(queryKey)?.status === 'error' ? false : undefined;
  };

  let resolved = false;
  if (access.isResolved) {
    resolved = canReadRoles
      ? reads.settled
      : !readsOpened || openedRead.data !== undefined || openedRead.isError;
  }

  return {
    resolved,
    canGiveRole: (roleId) => rolesWithinReach([roleId], codesOf, holds),
    canManageMember,
    confirmManage: async (member) => {
      const known = canManageMember(member);
      if (known !== undefined) return known;
      const codes = await queryClient.fetchQuery(memberRead(member.membershipId));
      return codes.every(holds);
    },
  };
}
