import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';

import { readNow } from '@/core/http/queryClient.ts';
import type { Role } from '@/shared/api/app/app-schema.ts';
import type { AppBranch, BranchInput } from '@/shared/api/app/branches-contracts.ts';
import {
  branchListKey,
  fetchBranches,
  type RemovedBranchMember,
} from '@/shared/api/app/branches-manage-api.ts';
import { doctorCapability } from '@/shared/api/app/doctor-roles.ts';
import { fetchAllMembers } from '@/shared/api/app/users-api.ts';
import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { apiErrorReason, mapApiError } from '@/shared/errors/errorHandler.ts';
import {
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

/** clinozy-be refuses to close a branch that still has scheduled or confirmed visits to come. */
const COMING_VISITS = 'branch_has_coming_visits';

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

/** Whether two teams (or two weeks) hold the same entries, in any order. */
const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** Someone else changed the branch or its team since the form read them: nothing is written. */
const branchChanged = () =>
  new HttpError('Branch changed meanwhile', 409, '/app/branches', 'PATCH', {
    error: { reason: 'record_changed' },
  });

/**
 * Someone a save took off the branch who still has visits to come there (#202): those stay
 * booked with them, and they no longer see them. `name` is the Team's; null when the Team does
 * not hold them.
 */
export interface LeftWithVisits {
  membershipId: string;
  /** The branch they left (`brn_…`) — for the notice's id and the link's branch, never shown. */
  branchId: string;
  name: string | null;
  count: number;
  /**
   * They hold a doctor role (Doctor or Owner): the Appointments list can show their visits by
   * doctor. The count also holds the visits where they are the therapist, which it cannot.
   */
  isDoctor: boolean;
}

/**
 * What a save ended with: a branch added, or one saved — by its name. `rowsLeft`: the branch is
 * saved, a row typed under "Places & days" was refused and still holds its text. `leftWithVisits`:
 * who the save took off the branch with visits still to come there — only those with one or more.
 */
export type BranchSaveOutcome =
  | { kind: 'added'; name: string }
  | {
      kind: 'saved';
      name: string;
      rowsLeft?: boolean;
      leftWithVisits?: LeftWithVisits[];
    };

/** The branch an edit saves against, with who works there — both as the form last read them. */
export interface EditedBranch {
  branch: AppBranch;
  /** The team is sent only when the form's differs from it. */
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
  /** The rows typed under "Places & days" and not added: saved with the branch, after it. */
  rows?: {
    dirty: boolean;
    /** A row is half filled: it was shown where it is, and nothing is saved. */
    holdBack: () => boolean | Promise<boolean>;
    save: () => Promise<boolean>;
  };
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

/** What an edit sent, to tell later whether it landed. */
interface SentEdit {
  input: BranchInput;
  teamIds: readonly string[];
}

/** What an edit's write left: the branch as now saved, and who it took off the branch. */
interface EditWritten {
  now: EditedBranch;
  /** Empty when the team did not change, or the answer that would say never came. */
  removedMembers: readonly RemovedBranchMember[];
}

/** Whether a later read of the branch holds what an edit sent. */
function holds({ branch, teamIds }: EditedBranch, sent: SentEdit): boolean {
  const { workingDays, state, ...fields } = sent.input;
  return (
    sameSet(teamIds, sent.teamIds) &&
    sameSet(branch.workingDays, workingDays) &&
    // An empty State is not sent.
    (state === '' || branch.state === state) &&
    Object.entries(fields).every(
      ([field, value]) => branch[field as keyof typeof fields] === value,
    )
  );
}

/**
 * An edit of a branch, its team in the same request — all of it or none. Before a team is sent,
 * the branch and its team are read again: the team is a whole set, so a colleague's change of it
 * is refused rather than overwritten, and the invited and paused people the form does not list
 * stay on it. After a save whose answer never came the same read says whether it landed: then
 * there is nothing left to send, or the next change goes against what it left.
 */
function useEditSave() {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const saveBranch = useSaveBranch({ creating: false });
  /** The branch this form's saves now go against, once one of them has landed. */
  const base = useRef<{ from: EditedBranch; now: EditedBranch }>(null);
  const unanswered = useRef<SentEdit>(null);

  /** The branch to save against; `landed` when the unanswered save was this very one. */
  const settle = async (from: EditedBranch, sent: SentEdit) => {
    const known = base.current?.from === from ? base.current.now : from;
    const lost = unanswered.current;
    if (!lost && sameSet(sent.teamIds, known.teamIds)) return { now: known };
    let now: EditedBranch;
    try {
      now = await readEditedBranch(queryClient)(known, organizationId).queryFn();
    } catch (error) {
      throw lost ? error : beforeAnythingSaved(error);
    }
    const untouched =
      now.branch.updatedAt === known.branch.updatedAt &&
      sameSet(now.teamIds, known.teamIds);
    if (untouched) return { now };
    if (!(lost && holds(now, lost))) throw branchChanged();
    unanswered.current = null;
    base.current = { from, now };
    return { now, landed: holds(now, sent) };
  };

  return async (from: EditedBranch, sent: SentEdit): Promise<EditWritten> => {
    const { now, landed } = await settle(from, sent);
    if (landed) return { now, removedMembers: [] };
    const teamChanged = !sameSet(sent.teamIds, now.teamIds);
    try {
      const { branch, removedMembers } = await saveBranch.mutateAsync({
        branch: now.branch,
        input: sent.input,
        ...(teamChanged
          ? { memberIds: [...new Set([...sent.teamIds, ...(now.awayIds ?? [])])] }
          : {}),
      });
      unanswered.current = null;
      base.current = { from, now: { ...now, branch, teamIds: sent.teamIds } };
      return { now: base.current.now, removedMembers };
    } catch (error) {
      if (isOutcomeUnknown(error)) unanswered.current = sent;
      throw error;
    }
  };
}

/**
 * The branch drawer's save on the shared drawer save (KICKOFF §6.12 Branch
 * drawer, §6.0 States): checks first — a six-digit PIN code, a phone of ten
 * digits, an email that reads as one — then `saveBranch`. "A branch called Vesu
 * already exists" (409) outlines Name; closing a branch with visits to come (409
 * `branch_has_coming_visits`) says how many at Status; someone else's save
 * first (409 `record_changed`) offers Reload; a refused field opens its step; a
 * dropped connection keeps the draft with "Retry save". The save goes against the branch the form
 * was read from, never a copy refreshed behind it, and takes the team along ({@link useEditSave}):
 * refused, it changes nothing. What was typed under "Places & days" and not added is saved once
 * the branch is; a row refused then keeps the drawer open on the saved branch. One toast on
 * success: "Vesu branch added" / "Vesu saved". The outcome names who the save took off the
 * branch with visits still to come there (#202), for the drawer to say so.
 */
export function useBranchSave({
  form,
  edited: opened,
  members,
  presetOf,
  onStep,
  onDone,
  rows,
}: UseBranchSaveOptions) {
  const { t } = useTranslation(BRANCHES_NS);
  const queryClient = useQueryClient();
  const addBranch = useSaveBranch({ creating: true });
  const saveEdit = useEditSave();
  const {
    record: edited,
    reload,
    accept,
  } = useEditingRecord({
    record: opened,
    form,
    formOf: ({ branch, teamIds }) => branchFormOf(branch, teamIds),
    read: readEditedBranch(queryClient),
  });
  /** The form as a save left it when only its rows were refused: the next one sends the rows alone. */
  const savedForm = useRef<string>(null);

  /** Whether a Team member may be a visit's doctor — over the roles they hold, by preset. */
  const isDoctorMember = (member: TeamMember | undefined) =>
    member !== undefined &&
    doctorCapability(member.roleIds.map((id) => ({ id, preset: presetOf(id) })))(member);

  /** Who the save took off the branch with visits still to come there, named from the Team. */
  const leftWithVisitsOf = (
    branchId: string,
    removed: readonly RemovedBranchMember[],
  ): LeftWithVisits[] =>
    removed
      .filter((row) => row.comingVisits > 0)
      .map((row) => {
        const member = members.find((each) => each.membershipId === row.membershipId);
        return {
          membershipId: row.membershipId,
          branchId,
          name: member?.name ?? null,
          count: row.comingVisits,
          isDoctor: isDoctorMember(member),
        };
      });

  /** The edit, then its typed rows. */
  const writeEdit = async (
    from: EditedBranch,
    sent: SentEdit,
  ): Promise<BranchSaveOutcome> => {
    let name = from.branch.name;
    let leftWithVisits: LeftWithVisits[] = [];
    if (savedForm.current !== JSON.stringify(form.getValues())) {
      savedForm.current = null;
      const { now: saved, removedMembers } = await saveEdit(from, sent);
      ({ name } = saved.branch);
      leftWithVisits = leftWithVisitsOf(saved.branch.id, removedMembers);
      if (rows?.dirty) {
        accept(saved);
        savedForm.current = JSON.stringify(form.getValues());
      }
    }
    const rowsLeft = rows?.dirty === true && !(await rows.save());
    return {
      kind: 'saved',
      name,
      ...(rowsLeft && { rowsLeft }),
      ...(leftWithVisits.length > 0 && { leftWithVisits }),
    };
  };

  return useDrawerSave<BranchFormValues, BranchSaveOutcome>({
    form,
    fieldOrder: FIELD_ORDER,
    serverFields: SERVER_FIELDS,
    holdBack: rows?.holdBack,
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
      const reason = apiErrorReason(error);
      if (reason) {
        const words = mapApiError(error);
        if (reason === COMING_VISITS) {
          form.setError('active', { type: 'server', message: words });
          onStep('place');
        }
        notify.warning(words);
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
      if (edited) {
        return writeEdit(edited, { input: save.input, teamIds: save.memberIds ?? [] });
      }
      const added = await addBranch.mutateAsync(save);
      return { kind: 'added', name: added.branch.name };
    },
    onDone: (outcome) => onDone(outcome),
    staysOpen: (outcome) => outcome.kind === 'saved' && outcome.rowsLeft === true,
    toastId: 'branch-save-failed',
  });
}
