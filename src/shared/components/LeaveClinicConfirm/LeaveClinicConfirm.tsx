import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import { organizationPicker } from '@/lib/routes/index.ts';
import type { Member } from '@/shared/api/organization-contracts.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog/index.ts';
import { useDeferredRowRemoval } from '@/shared/hooks/useDeferredRowRemoval/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { renewSessionAfterLeaving } from '@/shared/tenancy/switch.ts';

import { LEAVE_CLINIC_KEYS, LEAVE_CLINIC_NS } from './leave-clinic-confirm.constants.ts';
import { useClinicName } from './use-clinic-name.ts';

/** The Undo window of a leave (D32: Undo toasts run 10,000ms). */
const UNDO_MS = 10_000;

/** Props of {@link LeaveClinicConfirm}. */
export interface LeaveClinicConfirmProps {
  /** Your own membership (`mem_…`) in the active clinic — never the owner's. */
  membershipId: string | null;
  /** Whether the question is showing. */
  open: boolean;
  /** "Stay", the ×, the backdrop, Esc — and the close after a confirm. */
  onOpenChange: (open: boolean) => void;
  /** Runs once the leave is scheduled. */
  onScheduled?: () => void;
}

/**
 * Leave clinic (D17): "Leave <clinic>?" and, on confirm, your row leaves the
 * Team at once while "Leaving <clinic>…" offers Undo for the full 10s — even
 * once the screen that raised it is gone (Settings closed), unless the page
 * goes or the person switches clinic or signs out, which send it at once; then
 * the membership goes (the self-service
 * leave, `POST /tenancy/organization/leave`) and the session moves on
 * (`renewSessionAfterLeaving`), and you land on your clinics (`/organization`)
 * — the clinic's pages would only fail from here. Someone who switched clinic
 * or signed out meanwhile stays where they went.
 *
 * Needs no team list: the Team's cached rows are patched when they exist.
 * Raised from the Users page (your own row) and from Settings › Account, so a
 * member who cannot read the team can still leave. The owner never sees it:
 * clinozy-be makes them transfer ownership first.
 */
export function LeaveClinicConfirm({
  membershipId,
  open,
  onOpenChange,
  onScheduled,
}: LeaveClinicConfirmProps) {
  const { t } = useTranslation(LEAVE_CLINIC_NS);
  const navigate = useNavigate();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const clinic = useClinicName();
  const scheduleRemoval = useDeferredRowRemoval<Member>(
    orgQueryKeys.members(organizationId),
  );
  // One leave per asking: a second press in the same question (a double click
  // the busy state has not caught yet) schedules nothing more.
  const hasScheduled = useRef(false);
  useEffect(() => {
    if (open) hasScheduled.current = false;
  }, [open]);

  return (
    <ConfirmDialog
      open={open && membershipId !== null}
      onOpenChange={onOpenChange}
      title={t(LEAVE_CLINIC_KEYS.title, { clinic })}
      description={t(LEAVE_CLINIC_KEYS.description, { clinic })}
      confirmLabel={t(LEAVE_CLINIC_KEYS.confirm)}
      cancelLabel={t(LEAVE_CLINIC_KEYS.stay)}
      destructive
      onConfirm={() => {
        if (!membershipId || hasScheduled.current) return;
        hasScheduled.current = true;
        scheduleRemoval({
          id: membershipId,
          kind: 'leave',
          // Kept on the device only; the self-service leave itself asks no reason.
          reason: 'not_needed',
          pendingMessage: t(LEAVE_CLINIC_KEYS.pending, { clinic }),
          committedMessage: t(LEAVE_CLINIC_KEYS.done, { clinic }),
          toastId: `leave-${membershipId}`,
          delayMs: UNDO_MS,
          afterRemoved: async (isCurrent) => {
            const hasMovedOn = await renewSessionAfterLeaving(organizationId);
            if (!(hasMovedOn && isCurrent())) return;
            await navigate({ ...organizationPicker(), replace: true });
          },
        });
        onScheduled?.();
      }}
    />
  );
}
