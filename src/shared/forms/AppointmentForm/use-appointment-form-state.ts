import { useState } from 'react';

import { PUBLIC_ID } from '@/lib/routes/search-params.ts';
import { appToday } from '@/shared/api/app/app-time.ts';
import { isAppointmentSlotLocked } from '@/shared/api/app/appointment-status.ts';
import type {
  AppointmentRow,
  AppointmentSlotDay,
  AppointmentSlotParams,
  AppointmentSlotStep,
  AppointmentStaff,
  AppointmentTreatment,
} from '@/shared/api/app/appointments-contracts.ts';
import type { BranchOption } from '@/shared/api/app/branches-api.ts';
import {
  type ConsultationPromise,
  consultationPromiseOf,
} from '@/shared/api/app/visit-consultation.ts';
import { defaultBranchId } from '@/shared/app/app-branch.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import {
  useAppointment,
  useAppointmentSlots,
  useBookableTreatments,
} from '@/shared/hooks/useAppointments/index.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { useContact } from '@/shared/hooks/useContacts/index.ts';
import { useOfferings } from '@/shared/hooks/useOfferings/index.ts';
import { usePreferences } from '@/shared/hooks/usePreferences/index.ts';
import { useTeamDirectory } from '@/shared/hooks/useTeamDirectory/index.ts';

import {
  applyAppointmentChange,
  type AppointmentDraft,
  type AppointmentFormChange,
  type AppointmentFormMode,
  type AppointmentFormPrefill,
  type AppointmentSlotsStatus,
  copiesAsIs,
  emptyDraft,
  isDraftDirty,
  newDraftOf,
  rebaseDraft,
  savedDraftOf,
  type SavedSlot,
  savedSlotOf,
  startingDoctorId,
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
  /** Who can be booked — the team (the API names no doctor role, M41). */
  staff: readonly AppointmentStaff[];
  /** The clinic's active treatments ("From offerings"). */
  treatments: readonly AppointmentTreatment[];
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
 * picked — and the open ones it can move to: another branch than its own, when there is one. Its
 * default doctor is not offered: the member's branch list (`GET /app/branches/my`) does not carry
 * it (api-integration §8 G5).
 */
function useBookingBranch(row: AppointmentRow | undefined, picked: string | null) {
  const { openBranches } = useBranches();
  const { preferences } = usePreferences();
  return {
    branchId:
      picked ?? row?.branchId ?? defaultBranchId(openBranches, preferences.branchFilter),
    branches:
      row && openBranches.some((branch) => branch.id !== row.branchId)
        ? openBranches
        : NO_BRANCHES,
  };
}

/**
 * The draft and where it started. The first draft is made once everything it
 * reads has loaded; when the saved booking changes under the form (a status
 * written here, a patient linked) the untouched fields follow it.
 */
function useDraftSession({
  ready,
  row,
  mode,
  today,
  startNew,
}: {
  ready: boolean;
  row: AppointmentRow | undefined;
  mode: AppointmentFormMode;
  today: string;
  startNew: () => AppointmentDraft;
}) {
  const [session, setSession] = useState<DraftSession | null>(null);
  if (ready && session === null) {
    const start = row ? savedDraftOf(row, mode, today) : startNew();
    setSession({ start, draft: start, base: row });
  }
  if (session?.base && row && row.updatedAt !== session.base.updatedAt) {
    const next = savedDraftOf(row, mode, today);
    setSession({
      start: next,
      draft: rebaseDraft(session.draft, session.start, next),
      base: row,
    });
  }
  const change = (next: AppointmentFormChange) =>
    setSession((current) =>
      current
        ? { ...current, draft: applyAppointmentChange(current.draft, next) }
        : current,
    );
  return { session, change };
}

/** The team and treatments the form picks from, and whether the team has loaded. */
function useCatalogs() {
  const team = useTeamDirectory();
  const treatments = useBookableTreatments();
  // The same cache entry as the treatments, whole.
  const offerings = useOfferings({ staleTime: 5 * 60_000 });
  return {
    staff: team.members,
    staffFetched: !team.isPending,
    treatments: treatments.data ?? NO_TREATMENTS,
    offerings: offerings.data,
  };
}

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
function useDraftReads(
  draft: AppointmentDraft,
  booking: { row: AppointmentRow | undefined; source: AppointmentRow | undefined },
  branchId: string | null,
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
  return {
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

/** A New form's first draft, its doctor the first one known (`startingDoctorId`). */
function startNewDraft({
  prefill,
  sources,
  firstStaffId,
  today,
}: {
  prefill: AppointmentFormPrefill;
  sources: ReturnType<typeof useNewFormSources>;
  firstStaffId: string | undefined;
  today: string;
}): AppointmentDraft {
  return newDraftOf(prefill, {
    person: sources.person,
    source: sources.source,
    today,
    doctorId: startingDoctorId([
      prefill.doctorId,
      sources.source?.doctorId,
      firstStaffId,
    ]),
  });
}

/**
 * One opening of the appointment form (KICKOFF §6.4): the team, treatments,
 * branch, person and copied booking it reads; the draft, started once they
 * have loaded; and the free slots that hang off it.
 */
export function useAppointmentFormState(
  input: AppointmentFormInput,
): AppointmentFormState {
  const [today] = useState(() => appToday());
  const access = useAppAccess();
  const prefill = input.prefill ?? NO_PREFILL;
  const row = input.mode === 'create' ? undefined : input.appointment;
  const mode = effectiveMode(input.mode, row);
  const readOnly = input.readOnly ?? false;
  const catalogs = useCatalogs();
  const sources = useNewFormSources(input.mode, prefill);
  const createReady = catalogs.staffFetched && sources.settled;
  const { session, change } = useDraftSession({
    ready: row !== undefined || (input.mode === 'create' && createReady),
    row,
    mode,
    today,
    startNew: () =>
      startNewDraft({
        prefill,
        sources,
        firstStaffId: catalogs.staff[0]?.id,
        today,
      }),
  });
  const draft = session?.draft ?? emptyDraft(today);
  // An Edit starts at its booking's branch, a Copy at its source's; a New one is the member's.
  const branch = useBookingBranch(row ?? sources.source, draft.branchId);
  const reads = useDraftReads(draft, { row, source: sources.source }, branch.branchId);
  const flags = bookingFlags(row, readOnly, access.can('appointments', 'edit'));
  return {
    ...reads,
    ...flags,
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
    draft,
    change,
    dirty: session !== null && isDraftDirty(draft, session.start),
    staff: catalogs.staff,
    treatments: catalogs.treatments,
    consultationPromise:
      catalogs.offerings !== undefined && branch.branchId !== null
        ? consultationPromiseOf({
            offeringId: draft.offeringId,
            branchId: branch.branchId,
            offerings: catalogs.offerings,
          })
        : 'added',
    branchId: branch.branchId,
    branches: branch.branches,
    saved: row ? savedSlotOf(row) : null,
    edit: mode === 'edit',
  };
}
