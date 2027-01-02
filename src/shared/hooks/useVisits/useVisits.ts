import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';

import { readBeforeSaving } from '@/core/http/queryClient.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { appToday } from '@/shared/api/app/app-time.ts';
import { nextLiveBooking } from '@/shared/api/app/appointment-status.ts';
import { fetchPersonAppointments } from '@/shared/api/app/appointments-api.ts';
import type { AppointmentRow } from '@/shared/api/app/appointments-contracts.ts';
import {
  type BranchOption,
  branchQueryKeys,
  fetchActiveBranches,
} from '@/shared/api/app/branches-api.ts';
import { clinicalNoteQueryKeys } from '@/shared/api/app/clinical-notes-api.ts';
import type { ClinicalNote } from '@/shared/api/app/clinical-notes-contracts.ts';
import { contactQueryKeys } from '@/shared/api/app/contacts-api.ts';
import {
  type DirectoryMember,
  type DirectoryRole,
  fetchRoleDirectory,
  fetchTeamDirectory,
  roleDirectoryQueryKey,
  teamDirectoryQueryKey,
} from '@/shared/api/app/directory-api.ts';
import { doctorAtBranch } from '@/shared/api/app/doctor-roles.ts';
import { leadQueryKeys } from '@/shared/api/app/leads-api.ts';
import {
  fetchPatientFile,
  patientFileQueryKeys,
} from '@/shared/api/app/patient-file-api.ts';
import {
  fetchMyPreferences,
  preferencesQueryKeys,
} from '@/shared/api/app/preferences-api.ts';
import {
  fetchOpenVisit,
  fetchVisit,
  fetchVisitCheckNotes,
  recordVisitCheck,
  removeVisitCheck,
  setVisitPaused,
  startVisit,
  type StartVisitOutcome,
  VISIT_WRITE_KEYS,
  type VisitCheckTarget,
  visitQueryKeys,
  type WalkInPlace,
} from '@/shared/api/app/visits-api.ts';
import {
  VISIT_CHECK_NOTE_TEXTS,
  type VisitCheck,
  type VisitRecord,
} from '@/shared/api/app/visits-contracts.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { openBranchFilter } from '@/shared/app/app-branch.ts';
import { askBranchChoice } from '@/shared/components/BranchChoiceDialog/index.ts';
import { AppError } from '@/shared/errors/AppError.ts';
import { apiErrorReason, isHttpError } from '@/shared/errors/HttpError.ts';
import { readValidationEntries } from '@/shared/errors/map-validation-errors.ts';
import {
  APPOINTMENT_FORM_KEYS,
  APPOINTMENT_FORM_NS,
} from '@/shared/forms/AppointmentForm/appointment-form.constants.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppMutation } from '@/shared/hooks/useAppMutation/index.ts';
import { useAppointmentSlotLabel } from '@/shared/hooks/useAppointments/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import {
  usePatientFile,
  usePatientFileReadsCheckIns,
} from '@/shared/hooks/usePatientFile/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';
import {
  findMyMembershipId,
  myMembershipQueryKey,
} from '@/shared/tenancy/my-membership.ts';

/**
 * The visit's server state on clinozy-be (api-integration §5.1, §5.4): the patient's open visit
 * — today's checked-in booking of their person — Start visit (a check-in, or a walk-in), the
 * pause, and the safety checks (`safety_check` notes at the visit). The visit's stage and its
 * complete are the appointments' and Today's own writes (`useMoveAppointment`, `useTodayMoves`).
 * Writes toast only their errors; the screens toast success in their own words.
 */

// ── Reads ──

/**
 * The patient's open visit, or null; idle without a patient, and until the member's access has
 * answered. The person comes from the file's read (the entry the file itself shows), so the visit
 * is asked for once the file has answered.
 *
 * @remarks
 * With `appointmentId` — the visit a card, Resume or an old `/visits/<id>` link names (bug 187,
 * VC12) — it is that booking while it is checked in and the patient's, else null: never another
 * visit of the day. Without it, today's first checked-in booking of the person, as before.
 */
export function useOpenVisit(patientId: string, appointmentId?: string) {
  const organizationId = useOrganizationId();
  const access = useAppAccess();
  const file = usePatientFile(patientId === '' ? undefined : patientId);
  const contactId = file.data?.patient.contactId ?? '';
  // A member who can't read the bookings (`appointment:read`) sees no open visit — asked nothing.
  const reads = access.can('appointments', 'view');
  const named = appointmentId ?? '';
  return useAppQuery({
    queryKey: [
      ...(named
        ? visitQueryKeys.one(organizationId, contactId, named)
        : visitQueryKeys.open(organizationId, contactId)),
      reads,
    ],
    queryFn: () => {
      if (!reads) return Promise.resolve(null);
      return named
        ? fetchVisit({ appointmentId: named, contactId })
        : fetchOpenVisit(contactId);
    },
    enabled: contactId !== '' && organizationId !== null && access.isResolved,
  });
}

/**
 * The visit's safety-check notes, oldest first (`GET …/clinical-notes?kind=safety_check&
 * appointment_id=`); idle without a visit, or while `enabled` is false — a member without
 * `patient:clinical_record:read` asks nothing. No toast: the flow shows the failure in its card.
 */
export function useVisitChecks(
  target: VisitCheckTarget | null,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const organizationId = useOrganizationId();
  const patientId = target?.patientId ?? '';
  const appointmentId = target?.appointmentId ?? '';
  return useAppQuery({
    queryKey: visitQueryKeys.checks(organizationId, patientId, appointmentId),
    queryFn: () => fetchVisitCheckNotes({ patientId, appointmentId }),
    enabled:
      enabled && patientId !== '' && appointmentId !== '' && organizationId !== null,
    // Shown in place: the checks card's Retry.
    notifyOnError: false,
  });
}

// ── Writes ──

/** What a Start visit sends: the patient and, for a walk-in, a doctor picked by hand. */
export interface StartVisitVars {
  patientId: string;
  /**
   * The walk-in's doctor when someone picked one; without it Start visit chooses
   * ({@link walkInDoctor}): the usual doctor, the branch's default doctor, then a doctor.
   */
  doctorId?: string | null;
}

/** What Start visit does past the visit itself. */
export interface StartVisitOptions {
  /**
   * Opens the person's later booking — the heads-up's Open (the caller's route, D20); without it
   * the heads-up has no action.
   */
  openBooking?: (appointmentId: string) => void;
}

/**
 * After a walk-in, the person's booking still to happen on a later day — or null. A failed read
 * is null too: the walk-in already landed, and the heads-up is only a heads-up.
 */
async function laterBookingOf(contactId: string): Promise<AppointmentRow | null> {
  try {
    const next = nextLiveBooking(await fetchPersonAppointments(contactId));
    return next && next.date > appToday() ? next : null;
  } catch {
    return null;
  }
}

/**
 * The branch a walk-in is started at, or the branches to ask between (bug 162) — always among
 * the ones the member works at (`openBranches`, from `GET /app/branches/my`), never the patient
 * file's branch as such: a patient is seen at every branch (P6), and the server refuses a branch
 * that is not the member's. Clear: the one branch picked in the header (its open ones,
 * `openBranchFilter`), the member's one open branch, the clinic's one open branch. Not clear —
 * every branch or several in the header, the member at two or more of them: those are asked
 * between, never guessed. Null when the member has no open branch.
 */
function walkInBranches(
  openBranches: readonly BranchOption[],
  pickedIds: readonly string[],
): { clear: BranchOption } | { ask: BranchOption[] } | null {
  const picked = openBranches.filter((branch) => pickedIds.includes(branch.id));
  const candidates = picked.length > 0 ? picked : [...openBranches];
  const [only, ...others] = candidates;
  if (!only) return null;
  return others.length === 0 ? { clear: only } : { ask: candidates };
}

/**
 * The walk-in's doctor (bugs 156, 162, 199): a doctor picked by hand; else the first of the
 * patient's usual doctor, the walk-in branch's default doctor and the signed-in member who may be
 * the doctor at that branch ({@link doctorAtBranch}: on the active team, a doctor's role, working
 * there or seeing every branch); else the first member of the team who may. Null when nobody may —
 * never the first of the team whatever their role, nor a doctor the server would refuse there.
 */
function walkInDoctor({
  picked,
  usual,
  branch,
  me,
  team,
  roles,
}: {
  picked: string | null | undefined;
  usual: string | null;
  branch: BranchOption;
  me: string;
  team: readonly DirectoryMember[];
  roles: readonly DirectoryRole[];
}): string | null {
  if (picked) return picked;
  const onTeam = new Map(team.map((member) => [member.id, member]));
  const canDoctorHere = doctorAtBranch(roles);
  const candidates = [usual, branch.defaultDoctorId ?? null, me];
  const named = candidates.find(
    (id) => id !== null && canDoctorHere(onTeam.get(id), branch.id),
  );
  return named ?? team.find((member) => canDoctorHere(member, branch.id))?.id ?? null;
}

/**
 * The server refused the walk-in's doctor — a `400`/`422` on `doctor_membership_id`, or the
 * reason `doctor_not_at_branch`: the team or the branches read here were out of date.
 */
function refusesWalkInDoctor(error: unknown): boolean {
  if (!isHttpError(error)) return false;
  if (apiErrorReason(error) === 'doctor_not_at_branch') return true;
  return (
    (error.status === 400 || error.status === 422) &&
    readValidationEntries(error.data).some(({ field }) =>
      field.endsWith('doctor_membership_id'),
    )
  );
}

/** What a Start visit did ({@link StartVisitOutcome}), and after a walk-in the person's later booking. */
export interface StartVisitResult {
  outcome: StartVisitOutcome;
  /** After a walk-in, the person's booking still to happen on a later day; else null. */
  later: AppointmentRow | null;
}

/**
 * "Start visit": the open visit, else today's booking checked in, else a walk-in at a branch the
 * member works at ({@link walkInBranches}) — only that last one needs a branch and a doctor, so
 * only it reads them and may refuse for want of one: a booking of today is checked in whatever
 * the team. A branch that is not clear is asked (`askBranchChoice`, shown by the
 * `BranchChoiceSlot` the patient file mounts); a cancelled choice starts nothing, and the call's `onSuccess` does not run. Not
 * optimistic; the caller opens the flow once it lands and the open visit has been read again. A
 * member with no membership to book with is refused before any call (403's words). After a
 * walk-in, a booking the person still has on a later day stays as it is (clinozy-be D3) — the
 * heads-up "Also booked · <day> · <time>" names it, with Open (D20). A doctor the server refuses
 * reads the team and the branches again, so the next try goes by fresh ones.
 */
export function useStartVisit({ openBooking }: StartVisitOptions = {}) {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const slotLabel = useAppointmentSlotLabel();
  // The file as this member reads it — its cached copy, when the file is open.
  const checkIns = usePatientFileReadsCheckIns();
  const start = useAppMutation<StartVisitResult, StartVisitVars>({
    mutationFn: async ({ patientId, doctorId }, action) => {
      const { patient } = await readBeforeSaving(queryClient, {
        queryKey: patientFileQueryKeys.detail(organizationId, patientId, checkIns),
        queryFn: () => fetchPatientFile(patientId, { checkIns }),
        staleTime: 'static',
      });
      // Read at the click, not at render: a slow start still knows who is starting the visit.
      const me = organizationId
        ? await readBeforeSaving(queryClient, {
            queryKey: myMembershipQueryKey(organizationId),
            queryFn: () => findMyMembershipId(organizationId),
            staleTime: Number.POSITIVE_INFINITY,
          })
        : null;
      // A member with no membership to book with is refused before any call (403's words).
      if (!me) {
        throw new AppError(
          i18n.t(ERRORS_KEYS.api.http403, { ns: ERRORS_NS }),
          403,
          'NO_MEMBERSHIP',
        );
      }
      /** The walk-in's branch and doctor — read, and asked, only when a walk-in is needed. */
      const walkIn = async (): Promise<WalkInPlace | null> => {
        // The header's pick is read at the click too: a click before it has loaded still starts
        // the visit at the branch the header shows, never at the default in the meantime.
        const [openBranches, preferences, team, roles] = await Promise.all([
          readBeforeSaving(queryClient, {
            queryKey: branchQueryKeys.active(organizationId),
            queryFn: fetchActiveBranches,
            staleTime: 5 * 60_000,
          }),
          readBeforeSaving(queryClient, {
            queryKey: preferencesQueryKeys.mine(organizationId),
            queryFn: fetchMyPreferences,
            staleTime: Number.POSITIVE_INFINITY,
          }),
          readBeforeSaving(queryClient, {
            queryKey: teamDirectoryQueryKey(organizationId),
            queryFn: fetchTeamDirectory,
            staleTime: 5 * 60_000,
          }),
          readBeforeSaving(queryClient, {
            queryKey: roleDirectoryQueryKey(organizationId),
            queryFn: fetchRoleDirectory,
            staleTime: 5 * 60_000,
          }),
        ]);
        const where = walkInBranches(
          openBranches,
          openBranchFilter(openBranches, preferences.branchFilter),
        );
        if (!where) {
          throw new AppError(
            i18n.t(APPOINTMENT_FORM_KEYS.validation.branch, { ns: APPOINTMENT_FORM_NS }),
            400,
            'NO_OPEN_BRANCH',
          );
        }
        let branch: BranchOption | undefined;
        if ('clear' in where) branch = where.clear;
        else {
          // Not clear: asked, never guessed (the patient file's `BranchChoiceSlot`).
          const pickedId = await askBranchChoice({
            branches: where.ask,
            homeBranchId: patient.homeBranchId,
          });
          branch = where.ask.find(({ id }) => id === pickedId);
        }
        // Cancelled: nothing is booked.
        if (!branch) return null;
        const doctor = walkInDoctor({
          picked: doctorId,
          usual: patient.doctorId,
          branch,
          me,
          team,
          roles,
        });
        // Nobody may be the doctor at this branch: no visit with the wrong person on it.
        if (!doctor) {
          throw new AppError(
            i18n.t(APPOINTMENT_FORM_KEYS.validation.noDoctorAtBranch, {
              ns: APPOINTMENT_FORM_NS,
            }),
            400,
            'NO_DOCTOR',
          );
        }
        return {
          branchId: branch.id,
          doctorId: doctor,
          // The key names the body it was made for: a true retry sends the same one, while a
          // click that now resolves another branch or doctor (the header changed) is a new write.
          idempotencyKey: `${action.idempotencyKey}:${branch.id}:${doctor}`,
        };
      };
      let outcome: StartVisitOutcome;
      try {
        outcome = await startVisit({
          contactId: patient.contactId,
          walkIn,
          idempotencyKey: action.idempotencyKey,
        });
      } catch (error) {
        // The team or the branches read here were out of date: the next try reads them afresh.
        if (refusesWalkInDoctor(error)) {
          void queryClient.invalidateQueries({
            queryKey: teamDirectoryQueryKey(organizationId),
          });
          void queryClient.invalidateQueries({
            queryKey: branchQueryKeys.active(organizationId),
          });
        }
        throw error;
      }
      if (outcome === 'cancelled') return { outcome, later: null };
      // The flow opens on success: the open visit must be read again first, or the file finds
      // none yet and closes the flow it was asked to open.
      await queryClient.refetchQueries({
        queryKey: visitQueryKeys.open(organizationId, patient.contactId),
      });
      const later =
        outcome === 'walk_in' ? await laterBookingOf(patient.contactId) : null;
      return { outcome, later };
    },
    onSuccess: ({ later }) => {
      if (!later) return;
      const slot = slotLabel(later.date, later.startTime);
      notify.info(
        i18n.t(APP_KEYS.appointments.toasts.alsoBooked, { ns: APP_NS, ...slot }),
        {
          ...(openBooking
            ? {
                action: {
                  label: i18n.t(APP_KEYS.appointments.toasts.openBooking, { ns: APP_NS }),
                  onClick: () => openBooking(later.id),
                },
              }
            : {}),
        },
      );
    },
    // A check-in moves the person's lead on and writes its activity line.
    invalidateKeys: [...VISIT_WRITE_KEYS, leadQueryKeys.all, contactQueryKeys.all],
  });
  const { mutate: startMutate } = start;
  // A cancelled branch choice started nothing: the caller's `onSuccess` (open the flow) skips it.
  const mutate = useCallback<typeof startMutate>(
    (...args) => {
      const [vars, options] = args;
      const onSuccess = options?.onSuccess;
      startMutate(vars, {
        ...options,
        onSuccess: (...successArgs) => {
          if (successArgs[0].outcome === 'cancelled') return;
          return onSuccess?.(...successArgs);
        },
      });
    },
    [startMutate],
  );
  return { ...start, mutate };
}

/** What a pause or a resume sends. */
export interface VisitPauseVars {
  appointmentId: string;
  /** Pause (true) or resume (false). */
  paused: boolean;
}

/** Pause the visit ("Pause" leaves the flow, the visit open) or resume it — not optimistic. */
export function useSetVisitPaused() {
  return useAppMutation<VisitRecord, VisitPauseVars>({
    mutationFn: (vars, action) => setVisitPaused({ ...vars, ...action }),
    invalidateKeys: [...VISIT_WRITE_KEYS],
  });
}

/** A tick or an untick: which check, and the done check's note an untick removes. */
export interface VisitCheckVars {
  check: VisitCheck;
  /** The check's note — set to untick it, null to tick it. */
  noteId: string | null;
}

/**
 * A visit's cached check notes with a tick or an untick applied — the tiles answer at once. A
 * tick's note has no id until the server answers (the tile waits for it before an untick).
 */
function withVisitCheck(
  data: unknown,
  { patientId, appointmentId, check, noteId }: VisitCheckTarget & VisitCheckVars,
): unknown {
  if (!Array.isArray(data)) return data;
  const notes = data as ClinicalNote[];
  if (noteId) return notes.filter((note) => note.id !== noteId);
  const provisional: ClinicalNote = {
    id: '',
    patientId,
    kind: 'safety_check',
    text: VISIT_CHECK_NOTE_TEXTS[check],
    appointmentId,
    diagnosisId: null,
    addedAt: new Date().toISOString(),
  };
  return [...notes, provisional];
}

/**
 * Tick a safety check of the visit (its note written at it) or untick it (the note deleted with
 * the reason `not_needed`, Q24 — the tile itself is the way back). Optimistic on the visit's
 * checks, put back if refused.
 */
export function useSetVisitCheck(target: VisitCheckTarget) {
  const organizationId = useOrganizationId();
  const { patientId, appointmentId } = target;
  return useAppMutation<ClinicalNote | null, VisitCheckVars>({
    mutationFn: async ({ check, noteId }, action) => {
      if (noteId) {
        await removeVisitCheck({ patientId, noteId });
        return null;
      }
      return recordVisitCheck({ patientId, appointmentId, check, ...action });
    },
    invalidateKeys: [clinicalNoteQueryKeys.all],
    optimisticQueries: {
      queryKey: visitQueryKeys.checks(organizationId, patientId, appointmentId),
      update: (data, vars) => withVisitCheck(data, { ...target, ...vars }),
    },
  });
}
