import { openBranchFilter } from '@/shared/app/app-branch.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { usePreferences } from '@/shared/hooks/usePreferences/index.ts';

/** The branches every room shows, and whether they are known yet. */
export interface UseBranchFilterResult {
  /** The open branches picked in the header (`brn_…`); empty = every branch. */
  branchIds: string[];
  isPending: boolean;
}

/**
 * The header's branch choice as every list, count and calendar filters by it (D32) — the one
 * place that reads the saved choice for a filter, so a branch closed since it was picked never
 * empties a room. While the open branches cannot be read, the saved choice stands as it is.
 */
export function useBranchFilter(): UseBranchFilterResult {
  const { preferences, isPending } = usePreferences();
  const { openBranches, isPending: branchesPending } = useBranches();
  const { branchFilter } = preferences;
  return {
    branchIds:
      openBranches.length === 0
        ? branchFilter
        : openBranchFilter(openBranches, branchFilter),
    isPending: isPending || (branchFilter.length > 0 && branchesPending),
  };
}
