import {
  type BranchOption,
  branchQueryKeys,
  fetchActiveBranches,
} from '@/shared/api/app/branches-api.ts';
import { type LoadFailure, queryFailure } from '@/shared/errors/load-failure.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

/** The clinic's open branches (main first), whether there are several, and whether they have loaded. */
export interface UseBranchesResult {
  /** The open branches ("Open · shown in pickers"), the main branch first. */
  openBranches: BranchOption[];
  /**
   * Whether two or more branches are open. With one, the clinic shows no
   * branch UI at all: no header picker, no Branches field, filter or column
   * (`users.md:95`; KICKOFF §6.12 One open branch). False until loaded.
   */
  isMultiBranch: boolean;
  isPending: boolean;
  /** Why they could not be read, for a screen that needs them. */
  failure: LoadFailure | null;
}

/**
 * The clinic's open branches — the one source for the header branch picker,
 * the user drawer, Offerings and every Filters popover (KICKOFF §6.12 Data).
 */
export function useBranches(): UseBranchesResult {
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const query = useAppQuery({
    queryKey: branchQueryKeys.active(organizationId),
    queryFn: fetchActiveBranches,
    staleTime: 5 * 60_000,
    // No toast, as before: until the branches answer, the clinic shows no branch UI.
    notifyOnError: false,
  });
  const openBranches = query.data ?? [];
  return {
    openBranches,
    isMultiBranch: openBranches.length > 1,
    isPending: query.isPending,
    failure: queryFailure(query),
  };
}
