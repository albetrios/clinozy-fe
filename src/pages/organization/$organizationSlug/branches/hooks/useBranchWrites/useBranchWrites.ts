import { branchQueryKeys } from '@/shared/api/app/branches-api.ts';
import type { BranchSave } from '@/shared/api/app/branches-contracts.ts';
import { saveBranch, type SavedBranch } from '@/shared/api/app/branches-manage-api.ts';
import { teamDirectoryQueryKey } from '@/shared/api/app/directory-api.ts';
import { preferencesQueryKeys } from '@/shared/api/app/preferences-api.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { useAppMutation } from '@/shared/hooks/useAppMutation/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

/**
 * Save a branch from the branch drawer (`saveBranch`): not optimistic ("Saving…") and silent —
 * the drawer's toast names the branch ("Vesu branch added" / "Vesu saved") and shows a failure
 * in place. Refreshes every branch read (the list and the header picker, so one-open-branch mode
 * follows at once), the Team and the team directory the booking forms read, whose members' branches
 * the team change moved, and the member's
 * preferences, whose branch choice a closed branch leaves. Answers the branch and who the save
 * took off it (#202).
 */
export function useSaveBranch({ creating }: { creating: boolean }) {
  const organizationId = useOrganizationStore((state) => state.organizationId);
  return useAppMutation<SavedBranch, BranchSave>({
    oneRecord: creating,
    mutationFn: (save, action) =>
      saveBranch({ save, idempotencyKey: action.idempotencyKey }),
    invalidateKeys: [
      branchQueryKeys.all,
      orgQueryKeys.members(organizationId),
      // Closing or reopening a branch takes it out of the saved branch choice.
      preferencesQueryKeys.mine(organizationId),
      // Who works here moved: the booking forms' doctor lists read the team directory (#202).
      teamDirectoryQueryKey(organizationId),
    ],
    // The drawer shows a failure in place: "Not saved · your changes are kept".
    notifyOnError: false,
  });
}
