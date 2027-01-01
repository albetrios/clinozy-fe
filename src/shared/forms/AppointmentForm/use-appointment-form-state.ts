import { useState } from 'react';

import { PUBLIC_ID } from '@/lib/routes/search-params.ts';
import { clockMinutes } from '@/shared/api/app/app-time.ts';
import { isAppointmentSlotLocked } from '@/shared/api/app/appointment-status.ts';
import type {
  AppointmentRow,
  AppointmentSlotParams,
  AppointmentSlotStep,
  AppointmentStaff,
  AppointmentTreatment,
} from '@/shared/api/app/appointments-contracts.ts';
import {
  APPOINTMENT_SLOT_STEPS,
  type AppointmentSlotDay,
  treatmentsSoldAt,
} from '@/shared/api/app/appointments-contracts.ts';
import type { BranchOption } from '@/shared/api/app/branches-api.ts';
import {
  type ConsultationPromise,
  consultationPromiseOf,
} from '@/shared/api/app/visit-consultation.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import {
  useAppointment,
  useAppointmentSlots,
  useBookableTreatments,
} from '@/shared/hooks/useAppointments/index.ts';
import { useAppRoles } from '@/shared/hooks/useAppRoles/index.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { useBranchFilter } from '@/shared/hooks/useBranchFilter/index.ts';
import { useAppToday } from '@/shared/hooks/useClinicTimeZone/index.ts';
import { useContact } from '@/shared/hooks/useContacts/index.ts';
import { useMyMembershipId } from '@/shared/hooks/useMyMembership/index.ts';
import { useOfferings } from '@/shared/hooks/useOfferings/index.ts';
import { useTeamDirectory } from '@/shared/hooks/useTeamDirectory/index.ts';

import {
  bookableAt,
  bookingBranchId,
  branchReach,
  staffAtBranch,
  startingDoctorAt,
} from './appointment-form-branch.ts';
import {
  applyAppointmentChange,
  type AppointmentDraft,
  type AppointmentFormChange,
  type AppointmentFormMode,
  type AppointmentFormPrefill,
  type AppointmentSlotsStatus,
  clearedTimeReason,
  type CommonTreatment,
  copiesAsIs,
  emptyDraft,
  freeTimeCheck,
  isDraftDirty,
  newDraftOf,
  offeredCommonTreatments,
  rebaseDraft,
  savedDraftOf,
  type SavedSlot,
  savedSlotOf,
  type SavedTreatment,
  startingDoctorId,
  timeNeedsCheck,
  whoOfContact,
} from './appointment-form-model.ts';

/** What opens the form: its mode, the booking (Edit, Reschedule), the prefill (New). */
export interface AppointmentFormInput {
  /** New (`create/`, a stacked booking), Edit or Reschedule (`$appointmentId/`). */
  mode: AppointmentFormMode;
  /**
   * Edit and Reschedule: the booking's id, known before the booking loads —
   * another id is another opening.
   */
  appointmentId?: string;
  /** Edit and Reschedule: the booking — the drawer shows its skeleton until it loads. */
  appointment?: AppointmentRow;
  prefill?: AppointmentFormPrefill;
  /** No Edit on Appointments: a read-only drawer (Q-A16). */
  readOnly?: boolean;
}

/** The draft, where it started, and the saved booking it was read from. */
interface DraftSession {
  start: AppointmentDraft;
  draft: AppointmentDraft;
  base: AppointmentRow | undefined;
  /** The New form's prefilled day, time and doctor the start was made from (bug 114). */
  prefillKey: string;
  /** A new length kept the picked time: it is checked against the new length's starts (bug 118). */
  timeCheck: boolean;
  /** The last time the check cleared, and why — the form says so (bug 118). */
  cleared: TimeCleared | null;
  /**
   * A New draft's doctor is the branch's starting one (`startingDoctorAt`) and follows the branch
   * until someone picks a doctor; a Day-view click's, a Copy's or a saved visit's doctor never
   * follows (bug 199).
   */
  doctorFollows: boolean;
  /** The picks the form last cleared — a doctor, a treatment — and why; the form says so. */
  picksCleared: readonly PickCleared[] | null;
}

/**
 * A pick the form cleared and why (bugs 198, 202, 203): the doctor does not work at the branch
 * picked, the treatment is not sold there, or the treatment was switched off meanwhile.
 */
interface PickCleared {
  kind: 'doctor' | 'treatment' | 'retired';
  /** The doctor's or the treatment's name. */
  name: string;
  /** The branch's name; empty for a treatment switched off. */
  branch: string;
}

/**
 * What the form knows about the branches and the team when a control changes the draft: who may
 * be booked where, what is sold where, and the doctor a branch starts with (bugs 198, 199, 202).
 */
interface BranchRules {
  /** The member booked at a branch, if they are on the team. */
  member: (doctorId: string) => AppointmentStaff | undefined;
  /** Whether the member may be booked at the branch. */
  reaches: (member: AppointmentStaff, branchId: string) => boolean;
  /** Whether a bookable treatment is sold at the branch; undefined for one not on the list. */
  sold: (offeringId: string, branchId: string) => boolean | undefined;
  branchName: (branchId: string) => string;
  /** The doctor a New visit at the branch starts with. */
  startingDoctor: (branchId: string) => string | null;
}

/** A picked time the form cleared, and why: its start passed, or the new length no longer fits. */
interface TimeCleared {
  date: string;
  time: string;
  minutes: number;
  reason: 'passed' | 'length';
}

/** One opening of the form: what it loaded, its draft, and what follows from both. */
export interface AppointmentFormState {
  /** The mode it runs in — a Reschedule of a booking that can no longer move is an Edit. */
  mode: AppointmentFormMode;
  /** The saved booking (Edit, Reschedule). */
  row: AppointmentRow | undefined;
  /** The booking a Copy or Rebook starts from (New). */
  source: AppointmentRow | undefined;
  prefill: AppointmentFormPrefill;
  readOnly: boolean;
  today: string;
  /** Whether the first draft exists — the drawer shows its skeleton until then. */
  started: boolean;
  draft: AppointmentDraft;
  change: (change: AppointmentFormChange) => void;
  /** The draft differs from where it started (Q-P1). */
  dirty: boolean;
  /**
   * Who can be booked at the form's branch — the members who work there, the owner and the admin
   * (bug 202); the draft's own doctor stays listed when they do not ({@link doctorAway}).
   */
  staff: readonly AppointmentStaff[];
  /** The draft's doctor is on the team but does not work at the branch — an old visit's (bug 202). */
  doctorAway: boolean;
  /** The draft's treatment is active but not sold at the form's branch (bug 198). */
  soldElsewhere: boolean;
  /** The clinic's active treatments sold at the form's branch ("From offerings", bug 198). */
  treatments: readonly AppointmentTreatment[];
  /** The "Common" treatments the clinic does not sell itself; none while its list loads (bug 105). */
  commonTreatments: readonly CommonTreatment[];
  /** The saved visit's treatment, kept by name once it is no longer sold (bug 203). */
  savedTreatment: SavedTreatment | undefined;
  /** What checkout does with a consultation's fee at the branch — added while that loads. */
  consultationPromise: ConsultationPromise;
  branchId: string | null;
  /** The branches it can move to — none to offer when its own is the only open one. */
  branches: readonly BranchOption[];
  isPatient: boolean;
  saved: SavedSlot | null;
  /**
   * The draft's doctor cannot be booked — suspended, or no longer here: the form asks for another
   * one. Never of a visit whose time is locked or that only reads.
   */
  doctorInactive: boolean;
  /** The picked time the form last cleared, and why — announced once each (bug 118). */
  timeCleared: TimeCleared | null;
  /** The doctor or treatment the form last cleared, and why — announced once each (bugs 198, 202, 203). */
  picksCleared: readonly PickCleared[] | null;
  /** Date & time locked — checked in or later (`S:352`). */
  locked: boolean;
  /** The day's free starts, or why it is closed; undefined while it loads or nothing is asked. */
  slots: AppointmentSlotDay | undefined;
  /** Why `slots` is missing: nothing asked yet, still loading, or the read failed. */
  slotsStatus: AppointmentSlotsStatus;
  slotStep: AppointmentSlotStep;
  setSlotStep: (step: AppointmentSlotStep) => void;
  canEdit: boolean;
  /** Cancelled or No show: final, the form reads. */
  closed: boolean;
  /** Read-only or closed — every control inert. */
  inert: boolean;
  edit: boolean;
}

const NO_PREFILL: AppointmentFormPrefill = {};
const NO_TREATMENTS: readonly AppointmentTreatment[] = [];
const NO_BRANCHES: readonly BranchOption[] = [];

/** Reschedule is a move: a booking that can no longer move opens as Edit. */
function effectiveMode(
  mode: AppointmentFormMode,
  row: AppointmentRow | undefined,
): AppointmentFormMode {
  if (mode === 'reschedule' && row && isAppointmentSlotLocked(row.status)) return 'edit';
  return mode;
}

/**
 * The doctor's free starts that day at the branch — asked once a date, a doctor and a branch
 * are set, never once locked. The booking being edited or moved is asked without its own
 * time (`exclude_appointment_id`): its saved start, and any start overlapping only itself,
 * are offered; every other booking still blocks. The room and machine the save will hold are
 * asked too — the booking's own (Edit, Reschedule) or the source's of a Copy that books as is —
 * so a start another booking holds them at is never offered and then refused.
 */
function slotQueryOf(
  draft: AppointmentDraft,
  context: {
    locked: boolean;
    step: AppointmentSlotStep;
    branchId: string | null;
    /** The saved booking (Edit, Reschedule); none for a New one or a Copy. */
    appointmentId: string | undefined;
    /** The booking whose room and machine the save keeps, if any. */
    holder: Pick<AppointmentRow, 'roomId' | 'machineId'> | undefined;
  },
): AppointmentSlotParams | null {
  if (!(draft.date && draft.doctorId && context.branchId) || context.locked) return null;
  const { roomId, machineId } = context.holder ?? {};
  return {
    date: draft.date,
    branchId: context.branchId,
    doctorId: draft.doctorId,
    durationMin: draft.durationMin,
    step: context.step,
    ...(context.appointmentId ? { excludeAppointmentId: context.appointmentId } : {}),
    ...(roomId ? { roomId } : {}),
    ...(machineId ? { machineId } : {}),
  };
}

/** A `who=` that names a contact (`con_…`) — anything else names nobody on clinozy-be. */
const contactIdOf = (id: string | undefined) =>
  id && PUBLIC_ID.test(id) && id.startsWith('con_') ? id : undefined;

/** What a New form loads before its first draft — the person, the booking it copies. */
function useNewFormSources(mode: AppointmentFormMode, prefill: AppointmentFormPrefill) {
  const create = mode === 'create';
  const contactId = create ? contactIdOf(prefill.whoId) : undefined;
  const person = useContact(contactId);
  const source = useAppointment(create ? prefill.copyOf : undefined);
  const settled =
    (!contactId || person.isFetched) && (!prefill.copyOf || source.isFetched);
  return {
    person: person.data ? whoOfContact(person.data) : undefined,
    source: source.data,
    settled,
  };
}

/**
 * The branch a booking files under (`S:331`) — a saved booking's or a Copy's own until another is
 * picked, a New one's the header's ({@link bookingBranchId}) — and the open ones it can go to: a
 * saved booking's when there is another than its own; a New one's whenever the member may book at
 * two or more, so the branch is always said and can be changed (bug 201).
 */
function useBookingBranch(
  booking: { row: AppointmentRow | undefined; source: AppointmentRow | undefined },
  picked: string | null,
) {
  const { openBranches, isPending } = useBranches();
  // The header's open picks: a branch closed since it was picked is not one.
  const { branchIds: pickedBranchIds } = useBranchFilter();
  const { row, source } = booking;
  const own = row ?? source;
  // A Copy whose source is at a branch the member cannot book at (closed, or not theirs) starts at
  // the one a New booking would, and offers every open branch — never stuck on the old one.
  const sourceBranch = openBranches.some((branch) => branch.id === source?.branchId)
    ? source?.branchId
    : undefined;
  const movable = own
    ? openBranches.some((branch) => branch.id !== own.branchId)
    : openBranches.length > 1;
  return {
    branchId:
      picked ??
      row?.branchId ??
      sourceBranch ??
      bookingBranchId(openBranches, pickedBranchIds),
    branches: movable ? openBranches : NO_BRANCHES,
    openBranches,
    branchesFetched: !isPending,
  };
}

/**
 * What a New form's prefill starts its draft from — the day, the time and the doctor a Day-view
 * click hands over. Another one is another start (bug 114).
 */
const prefillKeyOf = (prefill: AppointmentFormPrefill) =>
  [prefill.date ?? '', prefill.time ?? '', prefill.doctorId ?? ''].join('|');

/**
 * A New session after its prefill arrived or changed (bug 114): the untouched fields follow the new
 * start, a time the member picked stays. A clicked time arriving after the length changed is
 * checked like a kept one (bugs 114, 118); so is a kept time when the clinic's zone moved today.
 */
function prefillFollowed(
  session: DraftSession,
  next: AppointmentDraft,
  input: { prefillKey: string; doctorFollows: boolean },
): DraftSession {
  const draft = rebaseDraft(session.draft, session.start, next);
  const arrived = draft.time !== null && draft.time !== session.draft.time;
  const untouched = session.draft.doctorId === session.start.doctorId;
  return {
    ...session,
    start: next,
    draft,
    prefillKey: input.prefillKey,
    doctorFollows: input.doctorFollows && (session.doctorFollows || untouched),
    // A kept time is checked again: the clinic's zone that came in may have moved today past it.
    timeCheck: arrived ? draft.durationMin !== next.durationMin : draft.time !== null,
  };
}

/**
 * The session the form's inputs call for, or null when it is current: the first one once everything
 * it reads has loaded; the saved booking changed under it; a New form's prefill arrived or changed.
 */
function syncedSession(
  session: DraftSession | null,
  input: {
    ready: boolean;
    row: AppointmentRow | undefined;
    mode: AppointmentFormMode;
    today: string;
    prefillKey: string;
    startNew: () => AppointmentDraft;
    /** A New draft's doctor is the branch's starting one, nobody handed one over (bug 199). */
    doctorFollows: boolean;
  },
): DraftSession | null {
  const { ready, row, mode, today, prefillKey, startNew } = input;
  if (session === null) {
    if (!ready) return null;
    const start = row ? savedDraftOf(row, mode, today) : startNew();
    return {
      start,
      draft: start,
      base: row,
      prefillKey,
      timeCheck: false,
      cleared: null,
      doctorFollows: !row && input.doctorFollows,
      picksCleared: null,
    };
  }
  if (session.base && row && row.updatedAt !== session.base.updatedAt) {
    const next = savedDraftOf(row, mode, today);
    return {
      ...session,
      start: next,
      draft: rebaseDraft(session.draft, session.start, next),
      base: row,
    };
  }
  if (!session.base && !row && prefillKey !== session.prefillKey) {
    return prefillFollowed(session, startNew(), {
      prefillKey,
      doctorFollows: input.doctorFollows,
    });
  }
  return null;
}

/**
 * A draft moved to another branch (bugs 198, 199, 202): a doctor who follows the branch is the new
 * branch's starting one; a doctor picked — by hand, a Day-view click, a Copy, a saved visit — who
 * does not work there is cleared, and so is a treatment it does not sell. Each clearing is said.
 */
function branchMoved(
  draft: AppointmentDraft,
  context: { branchId: string; doctorFollows: boolean; rules: BranchRules },
): { draft: AppointmentDraft; cleared: PickCleared[] } {
  const { branchId, doctorFollows, rules } = context;
  const branch = rules.branchName(branchId);
  const cleared: PickCleared[] = [];
  let next = draft;
  if (doctorFollows) {
    next = { ...next, doctorId: rules.startingDoctor(branchId) };
  } else if (next.doctorId) {
    const member = rules.member(next.doctorId);
    if (member && !rules.reaches(member, branchId)) {
      next = { ...next, doctorId: null };
      cleared.push({ kind: 'doctor', name: member.name, branch });
    }
  }
  const { offeringId } = next;
  if (
    next.type === 'treatment' &&
    offeringId &&
    rules.sold(offeringId, branchId) === false
  ) {
    cleared.push({ kind: 'treatment', name: next.serviceLabel, branch });
    next = { ...next, serviceLabel: '', offeringId: null };
  }
  return { draft: next, cleared };
}

/** The session after one control's change — a new length under a picked time asks for a check. */
function changedSession(
  session: DraftSession,
  change: AppointmentFormChange,
  rules: BranchRules,
): DraftSession {
  let draft = applyAppointmentChange(session.draft, change);
  let { doctorFollows, picksCleared } = session;
  // A doctor picked — even the one it holds — is the member's, and no longer follows the branch.
  if (change.kind === 'doctor' && !isAppointmentSlotLocked(draft.status))
    doctorFollows = false;
  if (change.kind === 'branch' && draft.branchId !== session.draft.branchId) {
    const moved = branchMoved(draft, { branchId: change.branchId, doctorFollows, rules });
    draft = moved.draft;
    if (moved.cleared.length > 0) picksCleared = moved.cleared;
  }
  return {
    ...session,
    draft,
    doctorFollows,
    picksCleared,
    timeCheck: timeNeedsCheck(session.draft, draft, session.timeCheck),
  };
}

/**
 * A New session whose doctor follows the branch, once the branch's starting doctor is another one —
 * the branches, the roles or the member's own membership came in after the form opened (bug 199) —
 * or null when it holds them already. An untouched doctor moves its start too, so it is no edit; a
 * kept time is checked against the new doctor's starts.
 */
function doctorFollowed(session: DraftSession, want: string | null): DraftSession | null {
  const { draft, start } = session;
  if (session.base || !session.doctorFollows || draft.doctorId === want) return null;
  return {
    ...session,
    start: start.doctorId === draft.doctorId ? { ...start, doctorId: want } : start,
    draft: { ...draft, doctorId: want },
    timeCheck: draft.time !== null,
  };
}

/** The free starts a kept time is checked against: the draft's own day and length. */
interface SlotCheckReads {
  checkDay: AppointmentSlotDay | undefined;
  checkStep: AppointmentSlotStep;
  locked: boolean;
}

/**
 * The session once a kept time was checked (bug 118) — kept when it is free, else cleared with why —
 * or null while there is nothing to check or nothing to judge by yet.
 */
function timeChecked(session: DraftSession, reads: SlotCheckReads): DraftSession | null {
  if (!(session.timeCheck && reads.checkDay) || reads.locked) return null;
  const { draft } = session;
  const verdict = freeTimeCheck(draft, reads.checkDay, reads.checkStep);
  if (verdict === 'unknown') return null;
  if (verdict === 'keep' || !draft.date || !draft.time) {
    return { ...session, timeCheck: false };
  }
  return {
    ...session,
    timeCheck: false,
    draft: { ...draft, time: null },
    cleared: {
      date: draft.date,
      time: draft.time,
      minutes: draft.durationMin,
      reason: clearedTimeReason(draft, reads.checkDay, Date.now()),
    },
  };
}

/**
 * A New session without a treatment no longer on offer (bug 203) — its start too, so it is no
 * edit — or null when there is none to drop.
 */
function treatmentRetired(
  session: DraftSession,
  onOffer: readonly { id: string }[],
): DraftSession | null {
  const held = session.draft;
  const { offeringId } = held;
  if (session.base || held.type !== 'treatment' || offeringId === null) return null;
  if (onOffer.some((treatment) => treatment.id === offeringId)) return null;
  const retire = (draft: AppointmentDraft): AppointmentDraft =>
    draft.offeringId === offeringId
      ? { ...draft, serviceLabel: '', offeringId: null }
      : draft;
  // Said when the member sees it go: a pick emptied under them (a Copy starts without it).
  const said: PickCleared = { kind: 'retired', name: held.serviceLabel, branch: '' };
  return {
    ...session,
    start: retire(session.start),
    draft: retire(held),
    picksCleared: held.serviceLabel.trim() ? [said] : session.picksCleared,
  };
}

/**
 * The draft and where it started. The first draft is made once everything it
 * reads has loaded; when the saved booking changes under the form (a status
 * written here, a patient linked) the untouched fields follow it. A New form's
 * prefill that arrives or changes after it opened — the Day view's clicked time
 * comes a moment after the form (bug 114) — is taken the same way: every field
 * the member has not touched follows it, a time they picked stays.
 */
function useDraftSession({
  ready,
  row,
  mode,
  today,
  prefillKey,
  startNew,
  doctorFollows,
  rules,
}: {
  ready: boolean;
  row: AppointmentRow | undefined;
  mode: AppointmentFormMode;
  today: string;
  prefillKey: string;
  startNew: () => AppointmentDraft;
  doctorFollows: boolean;
  rules: BranchRules;
}) {
  const [session, setSession] = useState<DraftSession | null>(null);
  const synced = syncedSession(session, {
    ready,
    row,
    mode,
    today,
    prefillKey,
    startNew,
    doctorFollows,
  });
  if (synced) setSession(synced);
  const change = (next: AppointmentFormChange) =>
    setSession((current) => current && changedSession(current, next, rules));
  /** A doctor that follows the branch takes the branch's starting one (bug 199). */
  const followDoctor = (want: string | null, locked: boolean) => {
    const next = session && !locked && doctorFollowed(session, want);
    if (next) setSession(next);
  };
  /**
   * The free starts read for the draft's own day and length: a time a new length kept is kept
   * when it is one of them, else cleared — "Pick a time" (bug 118). Read only once the new
   * length's starts arrive, never from the old ones.
   */
  const checkTime = (reads: SlotCheckReads) => {
    const next = session && timeChecked(session, reads);
    if (next) setSession(next);
  };
  /**
   * A New draft's treatment that is not on offer — a Copy of a visit whose treatment was switched
   * off or deleted (bug 203): it is not booked as is; step 1 asks for one, and the save waits.
   */
  const retireTreatment = (onOffer: readonly { id: string }[] | undefined) => {
    const next = session && onOffer && treatmentRetired(session, onOffer);
    if (next) setSession(next);
  };
  return {
    session,
    timeCheck: session?.timeCheck ?? false,
    timeCleared: session?.cleared ?? null,
    picksCleared: session?.picksCleared ?? null,
    change,
    checkTime,
    retireTreatment,
    followDoctor,
  };
}

/** The team and treatments the form picks from, and whether the team has loaded. */
function useCatalogs() {
  const team = useTeamDirectory();
  const roles = useAppRoles();
  const me = useMyMembershipId();
  const treatments = useBookableTreatments();
  // The same cache entry as the treatments, whole.
  const offerings = useOfferings({ staleTime: 5 * 60_000 });
  return {
    staff: team.members,
    staffFetched: !team.isPending,
    roles: roles.roles,
    me,
    treatments: treatments.data ?? NO_TREATMENTS,
    /** The active treatments once read — undefined while they load. */
    treatmentsRead: treatments.data,
    offerings: offerings.data,
    // A failed read offers the built-ins, as to a clinic with none: the desk can still book.
    commonTreatments: offeredCommonTreatments(
      offerings.data ?? (offerings.isError ? [] : undefined),
    ),
  };
}

/** What checkout does with a consultation's fee at the branch — added while that loads. */
function consultationPromiseFor(
  offerings: ReturnType<typeof useCatalogs>['offerings'],
  offeringId: string | null,
  branchId: string | null,
): ConsultationPromise {
  if (offerings === undefined || branchId === null) return 'added';
  return consultationPromiseOf({ offeringId, branchId, offerings });
}

/** The saved visit's treatment as booked — none for a New one (bug 203). */
const savedTreatmentOf = (row: AppointmentRow | undefined): SavedTreatment | undefined =>
  row
    ? { label: row.serviceLabel, offeringId: row.offeringId, minutes: row.durationMin }
    : undefined;

/** What the saved booking leaves editable: a Cancelled or No-show one is final. */
function bookingFlags(
  row: AppointmentRow | undefined,
  readOnly: boolean,
  mayEdit: boolean,
) {
  const closed = row?.status === 'cancelled' || row?.status === 'no_show';
  return { closed, inert: readOnly || closed, canEdit: !readOnly && mayEdit };
}

/**
 * Why the grid has no day to draw: nothing asked (no branch or doctor yet), the read failed, or
 * it is still on its way — never a blank.
 */
function slotsStatusOf({
  asked,
  isError,
  hasData,
}: {
  asked: boolean;
  isError: boolean;
  hasData: boolean;
}): AppointmentSlotsStatus {
  if (hasData) return 'ready';
  if (!asked) return 'idle';
  return isError ? 'error' : 'loading';
}

/** What hangs off the draft: the free slots. */
/** The finest grid the slots are asked on — a Day-view click lands on it. */
const FINEST_SLOT_STEP = Math.min(...APPOINTMENT_SLOT_STEPS) as AppointmentSlotStep;

/**
 * The grid a kept time is checked on (bug 118): the one shown when it lists the time's minute,
 * else the finest one — a Day-view click at 18:45 is checked on 15-minute rows.
 */
function checkStepOf(
  time: string | null,
  shown: AppointmentSlotStep,
): AppointmentSlotStep {
  return time !== null && clockMinutes(time) % shown !== 0 ? FINEST_SLOT_STEP : shown;
}

function useDraftReads(
  draft: AppointmentDraft,
  booking: { row: AppointmentRow | undefined; source: AppointmentRow | undefined },
  branchId: string | null,
  timeCheck: boolean,
) {
  const { row, source } = booking;
  const locked = row !== undefined && isAppointmentSlotLocked(draft.status);
  const [slotStep, setSlotStep] = useState<AppointmentSlotStep>(30);
  // A Copy goes through `…/copy` — keeping the source's room and machine — only as is.
  const copiedAsIs =
    source && branchId && copiesAsIs(draft, source, branchId) ? source : undefined;
  const query = slotQueryOf(draft, {
    locked,
    step: slotStep,
    branchId,
    appointmentId: row?.id,
    // The room and the machine stay with the branch it leaves.
    holder: row?.branchId === branchId ? row : copiedAsIs,
  });
  const slots = useAppointmentSlots(query);
  const checkStep = checkStepOf(draft.time, slotStep);
  const checkQuery =
    timeCheck && query && checkStep !== slotStep ? { ...query, step: checkStep } : null;
  const check = useAppointmentSlots(checkQuery);
  return {
    checkDay: checkQuery ? check.data : slots.data,
    checkStep,
    isPatient: draft.who?.kind === 'patient',
    locked,
    slots: slots.data,
    slotsStatus: slotsStatusOf({
      asked: query !== null,
      isError: slots.isError,
      hasData: slots.data !== undefined,
    }),
    slotStep,
    setSlotStep,
  };
}

/**
 * Whether the draft's doctor is not active: the server's word for the day asked, else — nothing asked,
 * or a day it closed for another reason first — they are missing from the team it lists. Never of a visit that is fixed.
 */
function isDoctorInactive({
  isFixed,
  doctorId,
  slots,
  staff,
  staffFetched,
}: {
  isFixed: boolean;
  doctorId: string | null;
  slots: AppointmentSlotDay | undefined;
  staff: readonly AppointmentStaff[];
  staffFetched: boolean;
}): boolean {
  if (isFixed || slots?.isOpen) return false;
  if (slots?.closedReason === 'doctor_inactive') return true;
  if (!doctorId || !staffFetched || staff.length === 0) return false;
  return !staff.some((member) => member.id === doctorId);
}

/**
 * A New form's first draft, its doctor the first one known (`startingDoctorId`): the Day view's
 * click, the copied visit's, else the branch's starting doctor (`startingDoctorAt`, bug 199).
 */
function startNewDraft({
  prefill,
  sources,
  branchId,
  branchDoctorId,
  today,
}: {
  prefill: AppointmentFormPrefill;
  sources: ReturnType<typeof useNewFormSources>;
  /** Where it starts: a Copy's own branch when the member can book there, else a New one's. */
  branchId: string | null;
  branchDoctorId: string | null;
  today: string;
}): AppointmentDraft {
  const draft = newDraftOf(prefill, {
    person: sources.person,
    source: sources.source,
    today,
    doctorId: startingDoctorId([
      prefill.doctorId,
      sources.source?.doctorId,
      branchDoctorId,
    ]),
  });
  return sources.source ? { ...draft, branchId } : draft;
}

/**
 * Who can be booked at the form's branch, and the rules a branch change applies (bugs 198, 199,
 * 202): the team the branch reaches, the treatments it sells, the doctor it starts with.
 */
function useBranchStaff(
  catalogs: ReturnType<typeof useCatalogs>,
  branch: ReturnType<typeof useBookingBranch>,
) {
  const reach = branchReach(catalogs.roles);
  const bookable = bookableAt(catalogs.roles);
  const branchOf = (branchId: string | null) =>
    branch.openBranches.find((option) => option.id === branchId);
  const startingDoctor = (branchId: string | null) =>
    startingDoctorAt({
      branch: branchOf(branchId) ?? (branchId ? { id: branchId } : undefined),
      team: catalogs.staff,
      roles: catalogs.roles,
      me: catalogs.me,
    });
  const rules: BranchRules = {
    member: (doctorId) => catalogs.staff.find((member) => member.id === doctorId),
    // A hand-picked owner or admin stays: the server books them at every branch.
    reaches: (member, branchId) => bookable(member, branchId),
    sold: (offeringId, branchId) => {
      const treatment = catalogs.treatments.find((item) => item.id === offeringId);
      return treatment && treatmentsSoldAt([treatment], branchId).length > 0;
    },
    branchName: (branchId) => branchOf(branchId)?.name ?? '',
    startingDoctor,
  };
  return { reach, bookable, rules, startingDoctor };
}

/** The draft's treatment is on the active list but not sold at the branch (bug 198). */
function isSoldElsewhere(
  offeringId: string | null,
  treatments: readonly AppointmentTreatment[],
  branchId: string | null,
): boolean {
  const treatment = treatments.find((item) => item.id === offeringId);
  return treatment !== undefined && treatmentsSoldAt([treatment], branchId).length === 0;
}

/** The draft's doctor, on the team, who does not work at the branch — an old visit's (bug 202). */
function isDoctorAway({
  doctorId,
  branchId,
  staff,
  reach,
  slots,
}: {
  doctorId: string | null;
  branchId: string | null;
  staff: readonly AppointmentStaff[];
  reach: ReturnType<typeof branchReach>;
  slots: AppointmentSlotDay | undefined;
}): boolean {
  if (slots?.closedReason === 'doctor_not_at_branch') return true;
  const member = staff.find((person) => person.id === doctorId);
  // A doctor held elsewhere; a member who may be nobody's doctor is not "at another branch".
  return member !== undefined && reach(member, null) && !reach(member, branchId);
}

/**
 * Where a New visit starts before its draft names a branch, who can be booked there, and whether
 * everything its first draft reads has loaded — the team, the branches, the person and
 * the copied visit (bug 199: the starting doctor needs them all).
 */
function useFormStart(
  catalogs: ReturnType<typeof useCatalogs>,
  sources: ReturnType<typeof useNewFormSources>,
  row: AppointmentRow | undefined,
) {
  const startBranch = useBookingBranch({ row, source: sources.source }, null);
  const branchStart = useBranchStaff(catalogs, startBranch);
  // Not the roles: a slow role read never holds the form — its doctor follows once they come in.
  const createReady =
    catalogs.staffFetched && startBranch.branchesFetched && sources.settled;
  return { startBranch, branchStart, createReady };
}

/**
 * One opening of the appointment form (KICKOFF §6.4): the team, treatments,
 * branch, person and copied booking it reads; the draft, started once they
 * have loaded; and the free slots that hang off it.
 */
export function useAppointmentFormState(
  input: AppointmentFormInput,
): AppointmentFormState {
  const today = useAppToday();
  const access = useAppAccess();
  const prefill = input.prefill ?? NO_PREFILL;
  const row = input.mode === 'create' ? undefined : input.appointment;
  const mode = effectiveMode(input.mode, row);
  const readOnly = input.readOnly ?? false;
  const catalogs = useCatalogs();
  const sources = useNewFormSources(input.mode, prefill);
  const { startBranch, branchStart, createReady } = useFormStart(catalogs, sources, row);
  const {
    session,
    timeCheck,
    timeCleared,
    picksCleared,
    change,
    checkTime,
    retireTreatment,
    followDoctor,
  } = useDraftSession({
    ready: row !== undefined || (input.mode === 'create' && createReady),
    row,
    mode,
    today,
    // Today is in it: a zone that arrives late moves an untouched New form to the clinic's today.
    prefillKey: `${prefillKeyOf(prefill)}|${today}`,
    startNew: () =>
      startNewDraft({
        prefill,
        sources,
        branchId: startBranch.branchId,
        branchDoctorId: branchStart.startingDoctor(startBranch.branchId),
        today,
      }),
    doctorFollows: !prefill.doctorId && !sources.source,
    rules: branchStart.rules,
  });
  const draft = session?.draft ?? emptyDraft(today);
  // An Edit starts at its booking's branch, a Copy at its source's; a New one is the member's.
  const branch = useBookingBranch({ row, source: sources.source }, draft.branchId);
  const reads = useDraftReads(
    draft,
    { row, source: sources.source },
    branch.branchId,
    timeCheck,
  );
  // The starts asked for this very draft — its day, doctor and length — never an older read.
  checkTime(reads);
  retireTreatment(catalogs.treatmentsRead);
  // Once the branches, the roles and the member are known, a following doctor is the branch's.
  if (createReady) {
    followDoctor(branchStart.startingDoctor(branch.branchId), reads.locked);
  }
  const flags = bookingFlags(row, readOnly, access.can('appointments', 'edit'));
  return {
    ...reads,
    ...flags,
    doctorAway: isDoctorAway({
      doctorId: draft.doctorId,
      branchId: branch.branchId,
      staff: catalogs.staff,
      reach: branchStart.reach,
      slots: reads.slots,
    }),
    doctorInactive: isDoctorInactive({
      isFixed: reads.locked || flags.inert,
      doctorId: draft.doctorId,
      slots: reads.slots,
      staff: catalogs.staff,
      staffFetched: catalogs.staffFetched,
    }),
    mode,
    row,
    source: sources.source,
    prefill,
    readOnly,
    today,
    started: session !== null,
    timeCleared,
    picksCleared,
    draft,
    change,
    dirty: session !== null && isDraftDirty(draft, session.start),
    staff: staffAtBranch(catalogs.staff, {
      branchId: branch.branchId,
      heldId: draft.doctorId,
      reach: branchStart.bookable,
    }),
    treatments: treatmentsSoldAt(catalogs.treatments, branch.branchId),
    soldElsewhere: isSoldElsewhere(
      draft.offeringId,
      catalogs.treatments,
      branch.branchId,
    ),
    commonTreatments: catalogs.commonTreatments,
    savedTreatment: savedTreatmentOf(row),
    consultationPromise: consultationPromiseFor(
      catalogs.offerings,
      draft.offeringId,
      branch.branchId,
    ),
    branchId: branch.branchId,
    branches: branch.branches,
    saved: row ? savedSlotOf(row) : null,
    edit: mode === 'edit',
  };
}
