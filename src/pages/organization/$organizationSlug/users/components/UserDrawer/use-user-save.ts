import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { readNow } from '@/core/http/queryClient.ts';
import { teamDirectoryQueryKey } from '@/shared/api/app/directory-api.ts';
import { fetchAllMembers, teamMemberOf } from '@/shared/api/app/users-api.ts';
import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import type { SavedMember } from '@/shared/api/organization-api.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { apiErrorReason, mapApiError } from '@/shared/errors/errorHandler.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useDrawerSave } from '@/shared/hooks/useDrawerSave/index.ts';
import {
  type EditingRecordRead,
  useEditingRecord,
} from '@/shared/hooks/useEditingRecord/index.ts';
import { useInviteMember } from '@/shared/hooks/useInvitations/index.ts';
import { useUpdateMember } from '@/shared/hooks/useMembers/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { USERS_KEYS, USERS_NS } from '../../users.constants.ts';
import {
  isMobileIncomplete,
  isUserEmail,
  userChangeOf,
  type UserDrawerStepId,
  userFormOf,
  type UserFormValues,
  userInviteOf,
} from './user-form.ts';

const K = USERS_KEYS.drawer;

/** Which step holds each field — a refused save opens the step of the first one it names. */
const FIELD_STEPS: Readonly<Record<keyof UserFormValues, UserDrawerStepId>> = {
  name: 'profile',
  phone: 'profile',
  email: 'profile',
  tone: 'profile',
  roleIds: 'profile',
  branchIds: 'profile',
  workingDays: 'hours',
  startsAt: 'hours',
  endsAt: 'hours',
  commissionPct: 'hours',
  active: 'hours',
};

/** The form fields in the drawer's order, for "the first field the server named". */
const FIELD_ORDER = Object.keys(FIELD_STEPS) as (keyof UserFormValues)[];

/**
 * clinozy-be's field names that the form spells differently, as the error mapper hands them
 * (`body.work_starts_at` → `workStartsAt`); a name the form shares needs no entry.
 */
const SERVER_FIELDS: Readonly<Record<string, keyof UserFormValues>> = {
  workStartsAt: 'startsAt',
  workEndsAt: 'endsAt',
  commissionPercent: 'commissionPct',
  status: 'active',
};

/** A branch a save took the member off where they still have visits to come (#202). */
export interface LeftBranchWithVisits {
  /** Who left it — the saved member (`mem_…`), for the link to their visits. */
  membershipId: string;
  branchId: string;
  count: number;
  /** The roles they hold after the save — whether the notice may link to their visits by doctor. */
  roleIds: readonly string[];
}

/**
 * What a save ended with: a member invited, or one saved — by their name (an invitee's email) —
 * with the branches the save took them off where visits are still to come there (only those with
 * one or more; none when the server does not say); or — an edit that changed nothing clinozy-be
 * keeps — `unchanged`: nothing was sent, so nothing may read "saved".
 */
export type UserSaveOutcome =
  | { kind: 'added' | 'saved'; name: string; leftWithVisits?: LeftBranchWithVisits[] }
  | { kind: 'unchanged'; name: string };

/** The branches a save's answer says it took them off, with visits still to come there. */
function leftWithVisitsOf(saved: SavedMember): {
  leftWithVisits?: LeftBranchWithVisits[];
} {
  const left = (saved.removedBranches ?? [])
    .filter((row) => row.comingVisits > 0)
    .map((row) => ({
      membershipId: saved.id,
      branchId: row.branchId,
      count: row.comingVisits,
      roleIds: saved.roleIds,
    }));
  return left.length > 0 ? { leftWithVisits: left } : {};
}

/** Options of {@link useUserSave}. */
export interface UseUserSaveOptions {
  form: UseFormReturn<UserFormValues>;
  /** The member an edit saves; null for a new user. */
  member: TeamMember | null;
  /** The only open branch: a user is saved on it (`users.md:95`); null with several. */
  singleBranchId: string | null;
  /** Open a step — the one holding the field a check or the server named. */
  onStep: (stepId: UserDrawerStepId) => void;
  /** The save went through; `another` when it was "Create & add another". */
  onDone: (outcome: UserSaveOutcome, another: boolean) => void;
}

/**
 * How an Edit user drawer reads its member again — a save refused as stale (the toast's
 * "Reload"): through the Team's own read, past the cache, so the Team behind the drawer and the
 * next opening show what was saved too. A member no longer on the Team is not found.
 */
const readTeamMember =
  (queryClient: QueryClient) =>
  (member: TeamMember, organizationId: string | null): EditingRecordRead<TeamMember> => ({
    queryKey: [...orgQueryKeys.members(organizationId), 'detail', member.membershipId],
    queryFn: async () => {
      const members = await readNow(queryClient, {
        queryKey: orgQueryKeys.membersAll(organizationId),
        queryFn: fetchAllMembers,
        staleTime: 0,
      });
      const fresh = members.find((row) => row.id === member.membershipId);
      if (!fresh) {
        throw new HttpError(
          'Member not found',
          404,
          '/tenancy/organization/memberships',
          'GET',
        );
      }
      return teamMemberOf(fresh, member.isSelf ? member.userId : null);
    },
  });

/** The user drawer's checks before anything is sent: a role, an email, a ten-digit mobile. */
function useUserChecks() {
  const { t } = useTranslation(USERS_NS);
  return (values: UserFormValues) => {
    if (values.roleIds.length === 0) {
      return { fields: ['roleIds' as const], message: t(K.noRole) };
    }
    if (!isUserEmail(values.email)) {
      return { fields: ['email' as const], message: t(K.emailInvalid) };
    }
    if (isMobileIncomplete(values.phone)) {
      return { fields: ['phone' as const], message: t(K.mobileInvalid) };
    }
    return null;
  };
}

/**
 * The user drawer's writes on the shared drawer save (KICKOFF §6.12 Save, §6.0 States). New: one
 * invitation (`useInviteMember` — the roles and every clinic detail in one call; one idempotency
 * key for the action, so a "Retry save" after a dropped answer never invites twice). Edit: one
 * `PATCH` of what changed, with the read's `updated_at` — the owner's roles and status, and your
 * own status, are never sent; an edit with nothing to send sends nothing and answers `unchanged`.
 * One toast for the whole save — "<name> added" / "<name> saved"
 * (D28). Checks first: a role, an email that reads as one, a mobile of ten digits. An email
 * already in the clinic outlines Email; a stale save says so in our own words and offers
 * "Reload". Answers the save and `record`, the member it saves against — read again on a Reload.
 * The outcome names the branches the save took them off with visits still to come there (#202),
 * for the drawer to say so.
 */
export function useUserSave({
  form,
  member,
  singleBranchId,
  onStep,
  onDone,
}: UseUserSaveOptions) {
  const writes = { suppressSuccessToast: true, notifyOnError: false } as const;
  const invite = useInviteMember({ ...writes, oneRecord: true });
  const update = useUpdateMember(writes);
  const check = useUserChecks();
  const queryClient = useQueryClient();
  const { record, reload } = useEditingRecord({
    record: member,
    form,
    formOf: userFormOf,
    read: readTeamMember(queryClient),
  });

  const organizationId = useOrganizationStore((state) => state.organizationId);
  // A member's roles and branches decide the booking forms' doctor lists (#202): refresh them.
  const refreshDirectory = () =>
    queryClient.invalidateQueries({ queryKey: teamDirectoryQueryKey(organizationId) });

  const write = async (): Promise<UserSaveOutcome> => {
    const values = form.getValues();
    if (record) {
      const change = userChangeOf(record, values, singleBranchId);
      if (!change) return { kind: 'unchanged', name: record.name };
      const saved = await update.mutateAsync({
        membershipId: record.membershipId,
        change,
      });
      void refreshDirectory();
      return { kind: 'saved', name: record.name, ...leftWithVisitsOf(saved) };
    }
    const created = await invite.mutateAsync(userInviteOf(values, singleBranchId));
    void refreshDirectory();
    return { kind: 'added', name: created.name, ...leftWithVisitsOf(created) };
  };

  const drawerSave = useDrawerSave<UserFormValues, UserSaveOutcome>({
    form,
    fieldOrder: FIELD_ORDER,
    serverFields: SERVER_FIELDS,
    check,
    onConflict: (error) => {
      const message = mapApiError(error);
      // Only "already in the clinic" is the email's fault; a stale save or a full plan is not.
      if (apiErrorReason(error) === 'membership_already_exists') {
        form.setError('email', { type: 'server', message });
        onStep('profile');
      }
      notify.warning(message);
    },
    onStale: record ? () => void reload() : undefined,
    onField: (field) => onStep(FIELD_STEPS[field as keyof UserFormValues]),
    write,
    onDone,
    toastId: 'user-save-failed',
  });
  return { ...drawerSave, record };
}
