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
  isOutcomeUnknown,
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

/**
 * Whether a later read of a branch differs from `before` only by its own team's write: its
 * version may have moved, and nothing else.
 */
const isAfterTeamWrite = (before: EditedBranch, after: EditedBranch) => {
  const expected = afterTeamWrite(before.branch, [
    ...after.teamIds,
    ...(after.awayIds ?? []),
  ]);
  const said = (branch: AppBranch) => JSON.stringify({ ...branch, updatedAt: '' });
  return said(after.branch) === said(expected);
};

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
    queryKey: [...branchListKey(organizationId), 'editing', branch.id],
    queryFn: async () => {
      const [branches, members] = await Promise.all([
        readNow(queryClient, {
          queryKey: branchListKey(organizationId),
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

/** Whether anyone else changed the branch or its team between two reads of this form. */
function changedElsewhere(
  known: EditedBranch,
  now: EditedBranch,
  ownTeamLanded: boolean,
) {
  if (ownTeamLanded) return !isAfterTeamWrite(known, now);
  return (
    now.branch.updatedAt !== known.branch.updatedAt ||
    !sameTeam(now.teamIds, known.teamIds)
  );
}

/**
 * The team half of an edit, written before the branch — a default must work there. `save` answers
 * the branch as it then is: clinozy-be clears a default who left, which moves the branch's own
 * `updated_at`. A change by anyone else is refused before anything more is written.
 */
function useTeamFirst() {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  /** The branch as last read here, a retry's start, and whether this form wrote its team. */
  const last = useRef<{ from: EditedBranch; now: EditedBranch; wrote: boolean }>(null);
  /** A team sent whose answer is not known: the next try finds out whether it landed. */
  const unconfirmed = useRef<{ from: EditedBranch; teamIds: readonly string[] }>(null);

  const lastOf = (from: EditedBranch) =>
    last.current?.from === from ? last.current : { from, now: from, wrote: false };
  const sentOf = (from: EditedBranch) =>
    unconfirmed.current?.from === from ? unconfirmed.current.teamIds : null;
  const readAgain = ({ now }: { now: EditedBranch }) =>
    readEditedBranch(queryClient)(now, organizationId).queryFn();

  /** Read the branch again, settling whether a lost team write landed. */
  const refresh = async (from: EditedBranch) => {
    const known = lastOf(from);
    const sent = sentOf(from);
    let now: EditedBranch;
    try {
      now = await readAgain(known);
    } catch (error) {
      throw sent || known.wrote ? error : beforeAnythingSaved(error);
    }
    const landed = sent !== null && sameTeam(now.teamIds, sent);
    if (changedElsewhere(known.now, now, landed)) throw branchChanged();
    unconfirmed.current = null;
    last.current = { from, now, wrote: known.wrote || landed };
    return now;
  };

  const write = async (
    from: EditedBranch,
    before: EditedBranch,
    teamIds: readonly string[],
  ) => {
    unconfirmed.current = { from, teamIds };
    try {
      await replaceBranchMembers(before.branch.id, [
        ...new Set([...teamIds, ...(before.awayIds ?? [])]),
      ]);
    } catch (error) {
      if (!isOutcomeUnknown(error)) unconfirmed.current = null;
      throw error;
    }
    const now = await readAgain({ now: before });
    if (!sameTeam(now.teamIds, teamIds) || changedElsewhere(before, now, true)) {
      throw branchChanged();
    }
    unconfirmed.current = null;
    last.current = { from, now, wrote: true };
    return now;
  };

  return {
    save: async (from: EditedBranch, teamIds: readonly string[]) => {
      const known = lastOf(from).now;
      if (!sentOf(from) && sameTeam(teamIds, known.teamIds)) return known;
      const now = await refresh(from);
      return sameTeam(now.teamIds, teamIds) ? now : write(from, now, teamIds);
    },
    wrote: (from: EditedBranch) => lastOf(from).wrote,
  };
}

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
  const { record: edited, reload } = useEditingRecord({
    record: opened,
    form,
    formOf: ({ branch, teamIds }) => branchFormOf(branch, teamIds),
    read: readEditedBranch(queryClient),
  });

  const teamFirst = useTeamFirst();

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
      const against = edited && (await teamFirst.save(edited, save.memberIds ?? []));
      try {
        const saved = await saveBranch.mutateAsync({
          ...(against ? { branch: against.branch, memberIdsBefore: save.memberIds } : {}),
          ...save,
        });
        return { kind: edited ? 'saved' : 'added', name: saved.name };
      } catch (error) {
        // The team is in place already: "Not saved" would be untrue.
        throw edited && teamFirst.wrote(edited) ? afterPartlySaved(error) : error;
      }
    },
    onDone: (outcome) => onDone(outcome),
    toastId: 'branch-save-failed',
  });
}
