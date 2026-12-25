import { useNavigate } from '@tanstack/react-router';
import { RadioGroup as RadioGroupPrimitive } from 'radix-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { queryClient } from '@/core/http/queryClient.ts';
import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import { deleteOrganization, transferOwnership } from '@/shared/api/organization-api.ts';
import { isOwnerRole } from '@/shared/api/organization-contracts.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { ConfirmDialog } from '@/shared/components/ConfirmDialog/index.ts';
import { DrawerField, DrawerInput } from '@/shared/components/DrawerField/index.ts';
import { RetryError } from '@/shared/components/RetryError/index.ts';
import { SettingsCard } from '@/shared/components/SettingsCard/index.ts';
import {
  SETTINGS_KEYS,
  SETTINGS_NS,
} from '@/shared/components/SettingsModal/settings.constants.ts';
import { useStepUpGuard } from '@/shared/components/StepUpDialog/index.ts';
import { Button } from '@/shared/components/ui/button.tsx';
import { RadioGroup } from '@/shared/components/ui/radio-group.tsx';
import { mapFrontendError } from '@/shared/errors/map-frontend-error.ts';
import { useMeContext } from '@/shared/hooks/useMeContext/index.ts';
import { useTeam } from '@/shared/hooks/useTeam/index.ts';
import { TriangleAlert } from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { meContextQueryKey } from '@/shared/tenancy/me-context.ts';
import { hydrateSessionContext } from '@/shared/tenancy/session-context.ts';
import { renewSessionAfterLeaving } from '@/shared/tenancy/switch.ts';

const G = SETTINGS_KEYS.panels.general;

/**
 * An owner-only write behind the step-up check. A refusal is told and thrown on, so the confirm
 * stays open; a step-up closes the confirm and runs the write again once it passes.
 */
function useOwnerWrite() {
  const { guard, stepUpDialog } = useStepUpGuard();
  const run = async (write: () => Promise<void>) => {
    let failure: unknown;
    await guard(write, {
      onError: (error) => {
        failure = error;
        notify.error(mapFrontendError(error));
      },
    });
    if (failure !== undefined) throw failure;
  };
  return { run, stepUpDialog };
}

/** The field both confirms ask for: the clinic's name typed out, so neither is one stray press. */
function TypedNameField({
  clinic,
  value,
  onChange,
  testId,
}: {
  clinic: string;
  value: string;
  onChange: (value: string) => void;
  testId: string;
}) {
  const { t } = useTranslation(SETTINGS_NS);
  const id = useId();
  return (
    <div className="px-(--drawer-pad-x) py-4">
      <DrawerField label={t(G.typeToConfirm, { clinic })} htmlFor={id}>
        <DrawerInput
          id={id}
          capitalize={false}
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          data-testid={testId}
        />
      </DrawerField>
    </div>
  );
}

const isTyped = (typed: string, clinic: string) =>
  clinic.trim().length > 0 && typed.trim() === clinic.trim();

/**
 * The former owner is an Admin now: the session is read again in place, so this page and the
 * clinic's permissions follow at once, and the members, who name the owner, are read again. The
 * transfer is already done, so a session read that fails is left to the next one. An answer that
 * lands after a move to another clinic is dropped.
 */
async function refreshAfterTransfer(organizationId: string | null) {
  void queryClient.invalidateQueries({ queryKey: orgQueryKeys.members(organizationId) });
  try {
    await hydrateSessionContext(
      () => useOrganizationStore.getState().organizationId === organizationId,
    );
  } catch {
    void queryClient.invalidateQueries({ queryKey: meContextQueryKey });
  }
}

/** One member who can take over, as a radio row: name and email. */
function CandidateRow({ member }: { member: TeamMember }) {
  return (
    <RadioGroupPrimitive.Item
      value={member.userId}
      data-testid={`org-transfer-pick-${member.membershipId}`}
      // The focus ring is the theme's (`data-focus` reaches any `data-slot`), never a fixed one.
      data-slot="radio-row"
      className="border-border hover:bg-muted/60 data-[state=checked]:border-primary data-[state=checked]:bg-muted flex min-h-14 w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-start transition-colors"
    >
      <span
        aria-hidden
        data-slot="pill"
        className="border-input mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border"
      >
        <RadioGroupPrimitive.Indicator className="bg-primary size-2 rounded-full" />
      </span>
      <span className="min-w-0 flex-1">
        <span dir="auto" className="text-body block font-medium break-words">
          {member.name}
        </span>
        <span dir="ltr" className="text-muted-foreground text-caption block truncate">
          {member.email}
        </span>
      </span>
    </RadioGroupPrimitive.Item>
  );
}

function TransferCard({ clinic }: { clinic: string }) {
  const { t } = useTranslation(SETTINGS_NS);
  const organizationId = useOrganizationStore((s) => s.organizationId);
  const team = useTeam();
  const { run, stepUpDialog } = useOwnerWrite();
  // The member, not their id: once handed over they leave the list, and the confirm still names them.
  const [picked, setPicked] = useState<TeamMember | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState('');

  const candidates = team.members.filter(
    (member) => member.status === 'active' && !member.isOwner,
  );
  const name = picked?.name ?? '';

  const transfer = () =>
    run(async () => {
      if (!picked) return;
      await transferOwnership(picked.userId);
      await refreshAfterTransfer(organizationId);
      notify.success(t(G.transferred, { name: picked.name }));
    });

  return (
    <SettingsCard
      title={t(G.transferTitle)}
      description={t(G.transferDescription)}
      data-testid="org-transfer"
    >
      {team.isError ? (
        <RetryError message={t(G.transferLoadFailed)} onRetry={team.refetch} />
      ) : null}
      {!(team.isPending || team.isError) && candidates.length === 0 ? (
        <p className="text-muted-foreground text-body" data-testid="org-transfer-empty">
          {t(G.transferEmpty)}
        </p>
      ) : null}
      {candidates.length > 0 ? (
        <div className="@container">
          <RadioGroup
            value={picked?.userId ?? ''}
            onValueChange={(userId) =>
              setPicked(candidates.find((member) => member.userId === userId) ?? null)
            }
            aria-label={t(G.transferPick)}
            className="grid gap-2 @md:grid-cols-2"
          >
            {candidates.map((member) => (
              <CandidateRow key={member.membershipId} member={member} />
            ))}
          </RadioGroup>
        </div>
      ) : null}
      {candidates.length > 0 ? (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="outline"
            disabled={!picked}
            onClick={() => {
              setTyped('');
              setConfirmOpen(true);
            }}
            data-testid="org-transfer-open"
          >
            {t(G.transferTitle)}
          </Button>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t(G.transferConfirmTitle, { name, clinic })}
        description={t(G.transferConfirmBody, { name })}
        cancelLabel={t(G.cancel)}
        confirmLabel={t(G.transferTitle)}
        confirmDisabled={!isTyped(typed, clinic)}
        onConfirm={transfer}
        testIds={{ dialog: 'org-transfer-dialog', accept: 'org-transfer-confirm' }}
      >
        <TypedNameField
          clinic={clinic}
          value={typed}
          onChange={setTyped}
          testId="org-transfer-typed"
        />
      </ConfirmDialog>
      {stepUpDialog}
    </SettingsCard>
  );
}

function DeleteCard({ clinic }: { clinic: string }) {
  const { t } = useTranslation(SETTINGS_NS);
  const navigate = useNavigate();
  const { run, stepUpDialog } = useOwnerWrite();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');

  const remove = () =>
    run(async () => {
      await deleteOrganization();
      // The token still names the deleted clinic, and `me/context` would answer 404 on it.
      await renewSessionAfterLeaving();
      notify.success(t(G.deleted, { clinic }));
      await navigate({ to: '/', replace: true });
    });

  return (
    <SettingsCard
      variant="danger"
      title={
        <>
          <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
          {t(G.deleteTitle)}
        </>
      }
      description={t(G.deleteDescription)}
      data-testid="org-delete"
    >
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="destructive"
          onClick={() => {
            setTyped('');
            setOpen(true);
          }}
          data-testid="org-delete-open"
        >
          {t(G.deleteTitle)}
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t(G.deleteConfirmTitle, { clinic })}
        description={t(G.deleteConfirmBody)}
        cancelLabel={t(G.cancel)}
        confirmLabel={t(G.deleteTitle)}
        confirmDisabled={!isTyped(typed, clinic)}
        destructive
        onConfirm={remove}
        testIds={{ dialog: 'org-delete-dialog', accept: 'org-delete-confirm' }}
      >
        <TypedNameField
          clinic={clinic}
          value={typed}
          onChange={setTyped}
          testId="org-delete-typed"
        />
      </ConfirmDialog>
      {stepUpDialog}
    </SettingsCard>
  );
}

/**
 * Settings › General, for the clinic's owner alone: hand the clinic to another active member, or
 * delete it. Both ask for the clinic's name typed out and a recent step-up; clinozy-be refuses
 * anyone but the owner. A personal workspace has neither.
 */
export function OrganizationOwnershipSection({ clinic }: { clinic: string }) {
  const isTeam = useOrganizationStore((s) => s.organizationType === 'TEAM');
  const mainRole = useMeContext().data?.myRoles[0];
  if (!(isTeam && mainRole && isOwnerRole(mainRole))) return null;
  return (
    <>
      <TransferCard clinic={clinic} />
      <DeleteCard clinic={clinic} />
    </>
  );
}
