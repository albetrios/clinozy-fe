import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { LOCALE_KEYS, LOCALE_NS } from '@/lib/i18n/locale.constants.ts';
import { copyText } from '@/lib/sensitive-clipboard.ts';
import { authApi } from '@/shared/api/auth-api.ts';
import { isOwnerRole } from '@/shared/api/organization-contracts.ts';
import { forceLogout } from '@/shared/auth/service.ts';
import { getAccessToken } from '@/shared/auth/token.ts';
import { TonePill } from '@/shared/components/Cells/TonePill/index.ts';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog/index.ts';
import {
  LEAVE_CLINIC_KEYS,
  LEAVE_CLINIC_NS,
  LeaveClinicConfirm,
  useClinicName,
} from '@/shared/components/LeaveClinicConfirm/index.ts';
import { SettingsCard } from '@/shared/components/SettingsCard/index.ts';
import {
  SETTINGS_KEYS,
  SETTINGS_NS,
} from '@/shared/components/SettingsModal/settings.constants.ts';
import { SettingsSectionHeader } from '@/shared/components/SettingsModal/SettingsPanelShell.tsx';
import { useStepUpGuard } from '@/shared/components/StepUpDialog/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { mapFrontendError } from '@/shared/errors/map-frontend-error.ts';
import { useMeContext } from '@/shared/hooks/useMeContext/index.ts';
import { useMyMembership } from '@/shared/hooks/useMyMembership/index.ts';
import { Copy, LogOut, ShieldCheck, Trash, TriangleAlert } from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { AccountPrivacyCard } from './AccountPrivacyCard/index.ts';
import { SignInClinicCard } from './SignInClinicCard/index.ts';

/**
 * One fact about the account: the label muted at the start, the value at the
 * end, a table row's `muted` hairline between rows.
 */
function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-b-muted flex min-h-10 items-center justify-between gap-4 border-b py-1.5 last:border-b-0">
      <dt className="text-muted-foreground text-body">{label}</dt>
      <dd className="text-body flex min-w-0 justify-end font-medium">{children}</dd>
    </div>
  );
}

/**
 * Your own membership in the active clinic when you may leave it: a team
 * clinic you do not own (clinozy-be refuses the owner — they transfer
 * ownership first). Fails closed: `null` on a personal workspace, for the
 * owner, and while anything is unknown.
 *
 * The id is read fresh for the active clinic (`useMyMembership`), never off the
 * cached session context: a clinic switch rewrites that context's clinic but
 * not its membership or roles, so it can name this clinic beside the previous
 * one's. Its roles are trusted only once its membership is this one — then
 * both came in the same answer.
 */
function useLeavableMembershipId(): string | null {
  const isTeam = useOrganizationStore((s) => s.organizationType === 'TEAM');
  const { id: membershipId, failure } = useMyMembership();
  const context = useMeContext().data;
  if (!(isTeam && membershipId) || failure) return null;
  if (context?.membershipId !== membershipId) return null;
  if (context.myRoles.some(isOwnerRole)) return null;
  return membershipId;
}

/**
 * "Leave clinic" in the danger zone, beside Delete account — open to every
 * member but the owner, whatever their role, since the Users page (where the
 * other Leave sits) is closed to most of them. Same question, same 10s Undo.
 */
function LeaveClinicRow({ membershipId }: { membershipId: string }) {
  const { t } = useTranslation(LEAVE_CLINIC_NS);
  const clinic = useClinicName();
  const [confirmLeave, setConfirmLeave] = useState(false);
  return (
    <>
      <div className="border-destructive-border flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-body font-medium">{t(LEAVE_CLINIC_KEYS.confirm)}</p>
          <p className="text-muted-foreground text-xs leading-[1.45]">
            {t(LEAVE_CLINIC_KEYS.body, { clinic })}
          </p>
        </div>
        <Button
          variant="destructive"
          onClick={() => setConfirmLeave(true)}
          data-testid="account-leave-clinic"
          className="self-start sm:self-auto"
        >
          <LogOut className="size-4" aria-hidden="true" />
          {t(LEAVE_CLINIC_KEYS.confirm)}
        </Button>
      </div>
      <LeaveClinicConfirm
        membershipId={membershipId}
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        onScheduled={() => setConfirmLeave(false)}
      />
    </>
  );
}

/**
 * Account section — read-only account metadata plus a destructive "danger
 * zone" gated behind a confirm dialog.
 *
 * **Delete** is wired to clinozy-be `DELETE /users/me`, which asks for a recent
 * step-up (a sign-in opens none), then tears down the local session. (A "Deactivate" button was removed: clinozy-be has no deactivate
 * endpoint, so it only ever fired a no-op success toast — delete is the real,
 * working destructive action.) **Leave clinic** sits beside it for a member
 * of a team clinic who is not its owner (`LeaveClinicRow`).
 */
export function AccountPanel() {
  const { t: tCommon } = useTranslation(LOCALE_NS);
  const { t } = useTranslation(SETTINGS_NS);
  const accountPanels = SETTINGS_KEYS.panels.account;
  const user = useAuthStore((s) => s.user);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { guard, stepUpDialog } = useStepUpGuard();
  const leavableMembershipId = useLeavableMembershipId();

  const userId = user?.id ?? '—';
  const email = user?.email ?? '—';
  const role = user?.role ?? 'user';

  const copyId = async () => {
    if (await copyText(userId)) {
      notify.success(i18n.t(ERRORS_KEYS.frontend.account.copySuccess, { ns: ERRORS_NS }));
    } else {
      notify.error(i18n.t(ERRORS_KEYS.frontend.account.copyFailed, { ns: ERRORS_NS }));
    }
  };

  const deleteAccount = useMutation({
    mutationFn: async () => {
      const token = getAccessToken();
      if (!token) throw new Error('Not authenticated');
      await authApi.deleteAccount(token);
    },
    onSuccess: () => {
      setConfirmDelete(false);
      notify.success(
        i18n.t(ERRORS_KEYS.frontend.account.accountDeletionPending, { ns: ERRORS_NS }),
      );
      // The account (and its session) no longer exists — tear down the local
      // session and route to /login. `logout` reason keeps it non-forced.
      forceLogout({ reason: 'logout' });
    },
  });

  /** Runs behind the step-up check; a failure is thrown on, so the confirm stays open. */
  const confirmDeletion = async () => {
    let failure: unknown;
    await guard(() => deleteAccount.mutateAsync(), {
      onError: (error) => {
        failure = error;
        notify.error(mapFrontendError(error));
      },
    });
    if (failure !== undefined) throw failure;
  };

  return (
    <div className="flex flex-col gap-4" data-testid="settings-section-account">
      <SettingsSectionHeader section="account" />

      <SettingsCard
        title={t(accountPanels.infoTitle)}
        description={t(accountPanels.infoDescription)}
      >
        <dl className="flex flex-col">
          <InfoRow label={t(accountPanels.accountIdLabel)}>
            <span className="flex min-w-0 items-center gap-1.5">
              {/* An id is data: it reads left to right on any page (the mono
                  kbd look of the design's ids, `preset.md:181`). */}
              <code
                dir="ltr"
                className="bg-muted text-foreground-soft truncate rounded-md px-1.5 py-0.5 font-mono text-xs"
              >
                {userId}
              </code>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={tCommon(LOCALE_KEYS.copyAccountId)}
                onClick={() => void copyId()}
                data-testid="account-copy-id"
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </span>
          </InfoRow>
          <InfoRow label={t(accountPanels.emailLabel)}>
            <span dir="ltr" className="truncate">
              {email}
            </span>
          </InfoRow>
          <InfoRow label={t(accountPanels.roleLabel)}>
            <TonePill tone="neutral" size="sm" className="capitalize">
              {role}
            </TonePill>
          </InfoRow>
          <InfoRow label={t(accountPanels.emailVerifiedLabel)}>
            <TonePill tone="sage" size="sm" icon={<ShieldCheck />}>
              {t(accountPanels.verified)}
            </TonePill>
          </InfoRow>
        </dl>
      </SettingsCard>

      <SignInClinicCard />

      <AccountPrivacyCard />

      <SettingsCard
        variant="danger"
        title={
          <>
            <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
            {t(accountPanels.dangerZone)}
          </>
        }
        description={t(accountPanels.dangerZoneDescription)}
        data-testid="danger-zone"
      >
        {leavableMembershipId ? (
          <LeaveClinicRow membershipId={leavableMembershipId} />
        ) : null}
        <div className="border-destructive-border flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-body font-medium">{t(accountPanels.deleteHeading)}</p>
            <p className="text-muted-foreground text-xs leading-[1.45]">
              {t(accountPanels.deleteBody)}
            </p>
          </div>
          <Button
            variant="destructive"
            onClick={() => setConfirmDelete(true)}
            data-testid="account-delete"
            className="self-start sm:self-auto"
          >
            <Trash className="size-4" aria-hidden="true" />
            {t(accountPanels.deleteAction)}
          </Button>
        </div>
      </SettingsCard>

      {/* Open until the request resolves — success routes away, the step-up check
          takes over from it; a failure stays so the user can retry — and it
          cannot be dismissed meanwhile. */}
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t(accountPanels.deleteTitle)}
        description={t(accountPanels.deleteDescription)}
        cancelLabel={t(accountPanels.deleteCancel)}
        confirmLabel={t(accountPanels.deleteConfirm)}
        destructive
        onConfirm={confirmDeletion}
        testIds={{ cancel: 'account-delete-cancel', accept: 'account-delete-confirm' }}
      />
      {stepUpDialog}
    </div>
  );
}
