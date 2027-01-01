import { useQueryClient } from '@tanstack/react-query';

import { readBeforeSaving } from '@/core/http/queryClient.ts';
import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { appToday } from '@/shared/api/app/app-time.ts';
import { nextLiveBooking } from '@/shared/api/app/appointment-status.ts';
import { fetchPersonAppointments } from '@/shared/api/app/appointments-api.ts';
import type { AppointmentRow } from '@/shared/api/app/appointments-contracts.ts';
import { clinicalNoteQueryKeys } from '@/shared/api/app/clinical-notes-api.ts';
import type { ClinicalNote } from '@/shared/api/app/clinical-notes-contracts.ts';
import { contactQueryKeys } from '@/shared/api/app/contacts-api.ts';
import { leadQueryKeys } from '@/shared/api/app/leads-api.ts';
import {
  fetchPatientFile,
  patientFileQueryKeys,
} from '@/shared/api/app/patient-file-api.ts';
import {
  fetchOpenVisit,
  fetchVisit,
  fetchVisitCheckNotes,
  recordVisitCheck,
  removeVisitCheck,
  setVisitPaused,
  startVisit,
  VISIT_WRITE_KEYS,
  type VisitCheckTarget,
  visitQueryKeys,
} from '@/shared/api/app/visits-api.ts';
import {
  VISIT_CHECK_NOTE_TEXTS,
  type VisitCheck,
  type VisitRecord,
} from '@/shared/api/app/visits-contracts.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { AppError } from '@/shared/errors/AppError.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppMutation } from '@/shared/hooks/useAppMutation/index.ts';
import { useAppointmentSlotLabel } from '@/shared/hooks/useAppointments/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useMyMembershipId } from '@/shared/hooks/useMyMembership/index.ts';
import {
  usePatientFile,
  usePatientFileReadsCheckIns,
} from '@/shared/hooks/usePatientFile/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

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

/** What a Start visit sends: the patient and, for a walk-in, the doctor the file defaults to. */
export interface StartVisitVars {
  patientId: string;
  /**
   * The walk-in's doctor — the file's default doctor; without one, the patient's usual doctor,
   * else the signed-in member.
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
 * "Start visit": the open visit, else today's booking checked in, else a walk-in at the patient's
 * home branch (`startVisit`). Not optimistic; the caller opens the flow once it lands and the open
 * visit has been read again. A member with no membership to book with is refused before any call
 * (403's words). After a walk-in, a booking the person still has on a later day stays as it is
 * (clinozy-be D3) — the heads-up "Also booked · <day> · <time>" names it, with Open (D20).
 */
export function useStartVisit({ openBooking }: StartVisitOptions = {}) {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const me = useMyMembershipId();
  const slotLabel = useAppointmentSlotLabel();
  // The file as this member reads it — its cached copy, when the file is open.
  const checkIns = usePatientFileReadsCheckIns();
  return useAppMutation<AppointmentRow | null, StartVisitVars>({
    mutationFn: async ({ patientId, doctorId }, action) => {
      const { patient } = await readBeforeSaving(queryClient, {
        queryKey: patientFileQueryKeys.detail(organizationId, patientId, checkIns),
        queryFn: () => fetchPatientFile(patientId, { checkIns }),
        staleTime: 'static',
      });
      const doctor = doctorId ?? patient.doctorId ?? me;
      if (!doctor) {
        throw new AppError(
          i18n.t(ERRORS_KEYS.api.http403, { ns: ERRORS_NS }),
          403,
          'NO_MEMBERSHIP',
        );
      }
      const outcome = await startVisit({
        contactId: patient.contactId,
        branchId: patient.homeBranchId,
        doctorId: doctor,
        idempotencyKey: action.idempotencyKey,
      });
      // The flow opens on success: the open visit must be read again first, or the file finds
      // none yet and closes the flow it was asked to open.
      await queryClient.refetchQueries({
        queryKey: visitQueryKeys.open(organizationId, patient.contactId),
      });
      return outcome === 'walk_in' ? laterBookingOf(patient.contactId) : null;
    },
    onSuccess: (later) => {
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
