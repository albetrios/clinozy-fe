import { type LoadFailure, queryFailure } from '@/shared/errors/load-failure.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import {
  findMyMembershipId,
  myMembershipQueryKey,
} from '@/shared/tenancy/my-membership.ts';

/** The member's own membership, for a view that cannot show anything without it. */
export interface MyMembership {
  /** As {@link useMyMembershipId} answers it. */
  id: string | null | undefined;
  /** It could not be read: the view says why instead of loading for ever. */
  failure: LoadFailure | null;
}

/**
 * The signed-in member's own membership id in the active organization (`mem_…`), for "Mine",
 * "(you)" and owner filters — `undefined` while it loads, `null` when there is none.
 *
 * @remarks
 * Read once per organization and kept for the session (a membership id never changes), off a
 * fresh session context for that organization (`findMyMembershipId` — never the cached one an
 * organization switch leaves holding the previous workspace's membership).
 */
export function useMyMembership(): MyMembership {
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const query = useAppQuery({
    queryKey: myMembershipQueryKey(organizationId),
    queryFn: () => findMyMembershipId(organizationId as string),
    enabled: userId !== null && organizationId !== null,
    staleTime: Number.POSITIVE_INFINITY,
    // A read still answering for the workspace just left retries; it is not the user's error.
    notifyOnError: false,
  });
  return { id: query.data, failure: queryFailure(query) };
}

/** {@link useMyMembership}'s id alone, for a filter or a "(you)" that can wait for it. */
export function useMyMembershipId(): string | null | undefined {
  return useMyMembership().id;
}
