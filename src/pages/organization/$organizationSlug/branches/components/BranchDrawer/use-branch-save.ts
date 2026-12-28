import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { readNow } from '@/core/http/queryClient.ts';
import type { Role } from '@/shared/api/app/app-schema.ts';
import type { AppBranch } from '@/shared/api/app/branches-contracts.ts';
import {
  branchListKey,
  fetchBranches,
  replaceBranchMembers,
} from '@/shared/api/app/branches-manage-api.ts';
import { fetchAllMembers } from '@/shared/api/app/users-api.ts';
import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { apiErrorReason, mapApiError } from '@/shared/errors/errorHandler.ts';
import {
  afterPartlySaved,
  beforeAnythingSaved,
  HttpError,
} from '@/shared/errors/HttpError.ts';
import { useDrawerSave } from '@/shared/hooks/useDrawerSave/index.ts';
import {
  type EditingRecordRead,
  useEditingRecord,
} from '@/shared/hooks/useEditingRecord/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { BRANCHES_KEYS, BRANCHES_NS } from '../../branches.constants.ts';
import { useSaveBranch } from '../../hooks/useBranchWrites/index.ts';
import {
  type BranchDrawerStepId,
  branchFormOf,
  type BranchFormValues,
  branchSaveOf,
  isBranchEmailInvalid,
  isBranchPhoneIncomplete,
  isBranchPinIncomplete,
  isBranchReviewLinkInvalid,
} from './branch-form.ts';

const K = BRANCHES_KEYS.drawer;

/** The form's own fields (the defaults sit together on step 3). */
type BranchField = keyof BranchFormValues;

/** Which step holds each field — a refused save opens the step of the first one it names. */
const FIELD_STEPS: Readonly<Record<BranchField, BranchDrawerStepId>> = {
  name: 'place',
  tone: 'place',
  isMain: 'place',
  active: 'place',
  addressLine1: 'place',
  addressLine2: 'place',
  area: 'place',
  city: 'place',
  pin: 'place',
  state: 'place',
  phone: 'contact',
  email: 'contact',
  gstNumber: 'contact',
  reviewLink: 'contact',
  workingDays: 'contact',
  opensAt: 'contact',
  closesAt: 'contact',
  teamIds: 'people',
  defaults: 'people',
};

/** The form fields in the drawer's order, for "the first field the server named". */
const FIELD_ORDER = Object.keys(FIELD_STEPS) as BranchField[];

/**
 * clinozy-be's field names that the form spells differently, as the error mapper hands them
 * (`body.postal_code` → `postalCode`); a name the form shares needs no entry.
 */
const SERVER_FIELDS: Readonly<Record<string, BranchField>> = {
  isActive: 'active',
  addressLineOne: 'addressLine1',
  addressLineTwo: 'addressLine2',
  postalCode: 'pin',
  membershipIds: 'teamIds',
  defaultDoctorMembershipId: 'defaults',
  defaultFrontDeskMembershipId: 'defaults',
  defaultTherapistMembershipId: 'defaults',
  defaultPharmacistMembershipId: 'defaults',
};

/** Whether two teams are the same people, in any order. */
const sameTeam = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** The default people, by the branch's own fields. */
const DEFAULT_FIELDS = [
  'defaultDoctorId',
  'defaultDeskId',
  'defaultTherapistId',
  'defaultPharmacistId',
] as const;

/** The branch as a write of this team leaves it: a default who is not on it is cleared. */
const afterTeamWrite = (branch: AppBranch, teamIds: readonly string[]): AppBranch => {
  const next = { ...branch };
  for (const field of DEFAULT_FIELDS) {
    const id = next[field];
    if (id !== null && !teamIds.includes(id)) next[field] = null;
  }
  return next;
};

/** Whether two reads of a branch say the same, whenever they were written. */
const sameBranch = (a: AppBranch, b: AppBranch) =>
  JSON.stringify({ ...a, updatedAt: '' }) === JSON.stringify({ ...b, updatedAt: '' });

/** Someone else changed the branch or its team since the form read them: nothing is written. */
const branchChanged = () =>
  new HttpError('Branch changed meanwhile', 409, '/app/branches', 'PATCH', {
    error: { reason: 'record_changed' },
  });

/** What a save ended with: a branch added, or one saved — by its name. */
export type BranchSaveOutcome =
  { kind: 'added'; name: string } | { kind: 'saved'; name: string };

/** The branch an edit saves against, with who works there — both as the form last read them. */
export interface EditedBranch {
  branch: AppBranch;
  /** The team is written only when the form's differs from it. */
  teamIds: readonly string[];
  /**
   * Invited and suspended people who work here: the form lists only who is active, and a team
   * write must keep them.
   */
  awayIds?: readonly string[];
}

/** Options of {@link useBranchSave}. */
export interface UseBranchSaveOptions {
  form: UseFormReturn<BranchFormValues>;
  /** The branch an edit opened on; null for a new one. */
  edited: EditedBranch | null;
  /** The Team, to keep each default on the team with the role. */
  members: readonly TeamMember[];
  /** The preset a role is — who may be each default. */
  presetOf: (roleId: string) => Role | null;
  /** Open a step — the one holding the field a check or the server named. */
  onStep: (stepId: BranchDrawerStepId) => void;
  onDone: (outcome: BranchSaveOutcome) => void;
}

/**
 * How an Edit branch drawer reads its branch and team again after someone else's save (the
 * toast's "Reload"): both lists, past the cache, so the table behind the drawer follows.
 */
const readEditedBranch =
  (queryClient: QueryClient) =>
  (
    { branch }: EditedBranch,
    organizationId: string | null,
  ): EditingRecordRead<EditedBranch> => ({
    queryKey: [...branchListKey(), 'editing', branch.id],
    queryFn: async () => {
      const [branches, members] = await Promise.all([
        readNow(queryClient, {
          queryKey: branchListKey(),
          queryFn: fetchBranches,
          staleTime: 0,
        }),
        readNow(queryClient, {
          queryKey: orgQueryKeys.membersAll(organizationId),
          queryFn: fetchAllMembers,
          staleTime: 0,
        }),
      ]);
      const fresh = branches.find((row) => row.id === branch.id);
      if (!fresh) throw new HttpError('Branch not found', 404, '/app/branches', 'GET');
      const here = members.filter((member) => member.branchIds.includes(fresh.id));
      const isActive = (member: (typeof here)[number]) => member.status === 'active';
      return {
        branch: fresh,
        teamIds: here.filter(isActive).map((member) => member.id),
        awayIds: here.filter((member) => !isActive(member)).map((member) => member.id),
      };
    },
  });

/**
 * The branch drawer's save on the shared drawer save (KICKOFF §6.12 Branch
 * drawer, §6.0 States): checks first — a six-digit PIN code, a phone of ten
 * digits, an email that reads as one — then `saveBranch`. "A branch called Vesu
 * already exists" (409) outlines Name; someone else's save
 * first (409 `record_changed`) offers Reload; a refused field opens its step; a
 * dropped connection keeps the draft with "Retry save". The save goes against the branch the form
 * was read from, never a copy refreshed behind it. The team is one whole set the server takes
 * without a version, so it is read again first: a branch or team someone changed meanwhile is
 * refused here, before anything is written. One toast on success:
 * "Vesu branch added" / "Vesu saved".
 */
export function useBranchSave({
  form,
  edited: opened,
  members,
  presetOf,
  onStep,
  onDone,
}: UseBranchSaveOptions) {
  const { t } = useTranslation(BRANCHES_NS);
  const queryClient = useQueryClient();
  const saveBranch = useSaveBranch({ creating: opened === null });
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const { record: edited, reload } = useEditingRecord({
    record: opened,
    form,
    formOf: ({ branch, teamIds }) => branchFormOf(branch, teamIds),
    read: readEditedBranch(queryClient),
  });

  /** The branch as this form's own team write left it: a retry goes on from there. */
  const ownWrite = useRef<{ from: EditedBranch; branch: EditedBranch } | null>(null);
  /** The team was sent before: finding it already in place is this form's doing. */
  const teamSent = useRef(false);

  /**
   * Write the team first when the form changed it — a default must work at the branch — and
   * answer the branch as it then is: clinozy-be clears a default who left, which moves the
   * branch's own `updated_at`.
   */
  const withTeamSaved = async (
    read: EditedBranch,
    teamIds: readonly string[],
  ): Promise<EditedBranch> => {
    const known = ownWrite.current?.from === read ? ownWrite.current.branch : read;
    if (sameTeam(teamIds, known.teamIds)) return known;
    const readAgain = readEditedBranch(queryClient)(known, organizationId).queryFn;
    let now: EditedBranch;
    try {
      now = await readAgain();
    } catch (error) {
      throw teamSent.current ? error : beforeAnythingSaved(error);
    }
    if (!(teamSent.current && sameTeam(now.teamIds, teamIds))) {
      const moved =
        now.branch.updatedAt !== known.branch.updatedAt ||
        !sameTeam(now.teamIds, known.teamIds);
      if (moved) throw branchChanged();
      teamSent.current = true;
      await replaceBranchMembers(known.branch.id, [
        ...new Set([...teamIds, ...(now.awayIds ?? [])]),
      ]);
      now = await readAgain();
    }
    // Its newer version is this form's only when nothing but its own team write changed it.
    const expected = afterTeamWrite(known.branch, [...teamIds, ...(now.awayIds ?? [])]);
    if (!(sameTeam(now.teamIds, teamIds) && sameBranch(now.branch, expected))) {
      throw branchChanged();
    }
    ownWrite.current = { from: read, branch: now };
    return now;
  };

  return useDrawerSave<BranchFormValues, BranchSaveOutcome>({
    form,
    fieldOrder: FIELD_ORDER,
    serverFields: SERVER_FIELDS,
    check: (values) => {
      if (isBranchPinIncomplete(values.pin)) {
        return { fields: ['pin'], message: t(K.pinInvalid) };
      }
      if (isBranchPhoneIncomplete(values.phone)) {
        return { fields: ['phone'], message: t(K.phoneInvalid) };
      }
      if (isBranchEmailInvalid(values.email)) {
        return { fields: ['email'], message: t(K.emailInvalid) };
      }
      if (isBranchReviewLinkInvalid(values.reviewLink)) {
        return { fields: ['reviewLink'], message: t(K.reviewLinkInvalid) };
      }
      return null;
    },
    onConflict: (error) => {
      // clinozy-be names a taken branch name with no reason (the save never sends `is_main`, so
      // a second main branch can't happen); anything else that conflicts says why.
      if (apiErrorReason(error)) {
        notify.warning(mapApiError(error));
        return;
      }
      const message = t(K.duplicate, { name: form.getValues('name').trim() });
      form.setError('name', { type: 'server', message });
      onStep('place');
      notify.warning(message);
    },
    onStale: edited ? () => void reload() : undefined,
    onField: (field) => onStep(FIELD_STEPS[field as BranchField]),
    write: async () => {
      const values = form.getValues();
      const team = members.filter((member) =>
        values.teamIds.includes(member.membershipId),
      );
      const save = branchSaveOf(values, { team, presetOf });
      const against = edited && (await withTeamSaved(edited, save.memberIds ?? []));
      try {
        const saved = await saveBranch.mutateAsync({
          ...(against ? { branch: against.branch, memberIdsBefore: save.memberIds } : {}),
          ...save,
        });
        return { kind: edited ? 'saved' : 'added', name: saved.name };
      } catch (error) {
        // The team is in place already: "Not saved" would be untrue.
        throw ownWrite.current?.from === edited ? afterPartlySaved(error) : error;
      }
    },
    onDone: (outcome) => onDone(outcome),
    toastId: 'branch-save-failed',
  });
}
