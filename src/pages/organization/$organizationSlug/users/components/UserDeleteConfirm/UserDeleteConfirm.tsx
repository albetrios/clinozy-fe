import { useTranslation } from 'react-i18next';

import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import type { Member } from '@/shared/api/organization-contracts.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog/index.ts';
import { useDeferredRowRemoval } from '@/shared/hooks/useDeferredRowRemoval/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { USERS_KEYS, USERS_NS } from '../../users.constants.ts';

/** The Undo window of a removal (D32: Undo toasts run 10,000ms). */
const UNDO_MS = 10_000;

/** The member a delete confirm is about. */
export interface UserDeleteTarget {
  member: TeamMember;
  /**
   * The grey pill under the title: the name from a row, the drawer's summary
   * line from a drawer ("Dr. Reenal Chaniyara · Doctor · Adajan").
   */
  record?: string;
}

/** Props of {@link UserDeleteConfirm}. */
export interface UserDeleteConfirmProps {
  /** The member to remove; the confirm is open while one is set. */
  target: UserDeleteTarget | null;
  /** "Keep it", the ×, the backdrop and Esc — and the confirm closing after the pick. */
  onClose: () => void;
  /** Runs once the removal is scheduled (the drawer closes itself). */
  onDeleted?: () => void;
}

/**
 * Delete a user (KICKOFF §6.12 Delete confirm; `users.md:238–252`): the shared
 * reason confirm titled "Delete this user?", the name (or the drawer's
 * summary) in its pill. The row leaves the Team at once and "Removing <name>…"
 * offers Undo for 10s, or until the person leaves the page; then the membership
 * goes, with the reason picked — for an invited member the invitation is
 * cancelled and the invited membership with it — and "<name> removed" says so
 * once clinozy-be has answered (`useDeferredRowRemoval`). Both are
 * `membership:delete`'s. Never the owner's or your own row: the screens offer
 * no Delete there.
 */
export function UserDeleteConfirm({
  target,
  onClose,
  onDeleted,
}: UserDeleteConfirmProps) {
  const { t } = useTranslation(USERS_NS);
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const scheduleRemoval = useDeferredRowRemoval<Member>(
    orgQueryKeys.members(organizationId),
  );

  return (
    <ConfirmDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t(USERS_KEYS.deleteUser.title)}
      reason={{ record: target ? (target.record ?? target.member.name) : undefined }}
      onConfirm={({ reason, note }) => {
        if (!target) return;
        const { member } = target;
        scheduleRemoval({
          id: member.membershipId,
          kind: member.status === 'invited' ? 'invitation' : 'member',
          reason,
          note: note ?? undefined,
          pendingMessage: t(USERS_KEYS.deleteUser.pending, { name: member.name }),
          committedMessage: t(USERS_KEYS.deleteUser.removed, { name: member.name }),
          toastId: `remove-user-${member.membershipId}`,
          delayMs: UNDO_MS,
        });
        onDeleted?.();
      }}
    />
  );
}
