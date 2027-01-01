import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import { LeaveClinicConfirm } from '@/shared/components/LeaveClinicConfirm/index.ts';

/** Props of {@link UserLeaveConfirm}. */
export interface UserLeaveConfirmProps {
  /** Your own row — never the owner's; the confirm is open while it is set. */
  member: TeamMember | null;
  /** "Stay", the ×, the backdrop and Esc. */
  onClose: () => void;
  /** Runs once the leave is scheduled (the drawer closes itself). */
  onScheduled?: () => void;
}

/**
 * The Users page's Leave clinic, off your own row: the shared
 * {@link LeaveClinicConfirm} (which Settings › Account raises too), fed that
 * row's membership.
 */
export function UserLeaveConfirm({
  member,
  onClose,
  onScheduled,
}: UserLeaveConfirmProps) {
  return (
    <LeaveClinicConfirm
      membershipId={member?.membershipId ?? null}
      open={member !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onScheduled={onScheduled}
    />
  );
}
