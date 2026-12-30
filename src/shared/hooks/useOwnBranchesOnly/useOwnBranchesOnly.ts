import {
  fetchOwnBranchesOnly,
  type OwnBranchesList,
  ownBranchesQueryKeys,
} from '@/shared/api/app/own-branches-api.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

/**
 * Whether an empty list says "at your branch" rather than "none yet" (bug 72): it is over the
 * reader's branches only. Idle for `null` — a list with rows, or still loading, has nothing to say.
 * While `isPending` neither is known, so the caller shows its skeleton; a failed read, like an
 * older server, keeps the words there were.
 */
export function useOwnBranchesOnly(asked: OwnBranchesList | null): {
  ownBranchesOnly: boolean;
  isPending: boolean;
} {
  const organizationId = useOrganizationId();
  const enabled = asked !== null && organizationId !== null;
  const query = useAppQuery({
    queryKey: ownBranchesQueryKeys.of(organizationId, asked),
    queryFn: () => (asked ? fetchOwnBranchesOnly(asked) : Promise.resolve(false)),
    enabled,
    // The list beside it says its own failure.
    notifyOnError: false,
  });
  return {
    ownBranchesOnly: query.data ?? false,
    isPending: enabled && query.isPending,
  };
}
