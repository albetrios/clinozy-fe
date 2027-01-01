import { useQueryClient } from '@tanstack/react-query';

import type { AppointmentStatus } from '@/shared/api/app/app-schema.ts';
import { appToday } from '@/shared/api/app/app-time.ts';
import {
  appointmentQueryKeys,
  fetchPersonAppointments,
} from '@/shared/api/app/appointments-api.ts';
import type { AppointmentRecord } from '@/shared/api/app/appointments-contracts.ts';
import type { PatientFile } from '@/shared/api/app/patient-file-contracts.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

/** A booking still to come: not yet checked in, completed, missed or cancelled. */
const BOOKED: ReadonlySet<AppointmentStatus> = new Set<AppointmentStatus>([
  'scheduled',
  'confirmed',
]);

/** What the rule reads of a booking. */
type RxFollowUpVisit = Pick<AppointmentRecord, 'date' | 'status'>;

/**
 * A prescription's follow-up date (bug 190; SF3): the patient's first booked visit (scheduled or
 * confirmed) strictly after `after`, the prescription's own day — a visit that day is the one it
 * is written at, and one booked the same day never hides the real next one — else the file's
 * follow-up date (an instant, read on the clinic's calendar) when it is after `after` too, else
 * none: a follow-up already past would print something wrong. Never an earlier prescription's
 * date. One rule for the drawer, Copy prescription and the visit flow's one-tap kit.
 */
export function rxFollowUpPrefill({
  visits,
  followUpAt,
  after,
}: {
  /** The person's bookings (any order); none without `appointment:read`. */
  visits: readonly RxFollowUpVisit[];
  /** The file's follow-up, an ISO instant. */
  followUpAt: string | null;
  after: string;
}): string | null {
  let booked: string | null = null;
  for (const visit of visits) {
    if (!BOOKED.has(visit.status) || visit.date <= after) continue;
    if (booked === null || visit.date < booked) booked = visit.date;
  }
  if (booked !== null) return booked;
  const fileDate = followUpAt ? appToday(new Date(followUpAt)) : null;
  return fileDate !== null && fileDate > after ? fileDate : null;
}

/** What {@link useRxFollowUpSource} reads of the patient's file. */
export type RxFollowUpFile = {
  patient: Pick<PatientFile['patient'], 'contactId' | 'followUpAt'>;
};

/**
 * How long a save waits for the person's bookings before it goes on without them (bug 190): the
 * drawer's Save on a new prescription, Copy prescription and the visit flow's kit. A read still
 * out then is not waited for — the file's date answers, and a late answer changes nothing.
 */
export const RX_FOLLOW_UP_WAIT_MS = 4_000;

/** `read`'s answer, or `fallback` when it fails or is still out after {@link RX_FOLLOW_UP_WAIT_MS}. */
function withinFollowUpWait<T>(read: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cap = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), RX_FOLLOW_UP_WAIT_MS);
  });
  return Promise.race([read.catch(() => fallback), cap]).finally(() =>
    clearTimeout(timer),
  );
}

/** The follow-up for a write made on one tap, from {@link useLoadRxFollowUp}. */
export type RxFollowUpLoad = (options: {
  /** The prescription's day. */
  after: string;
  /** The freshest read of the patient's file the caller holds; none → the file's date is none. */
  file: RxFollowUpFile | undefined;
}) => Promise<string | null>;

/**
 * The follow-up for a write made on one tap — Copy prescription, the visit flow's kit (bug 190):
 * the person's bookings asked of the server now (the Visits tab's query, so the read is shared and
 * cached for it), with the file the caller hands in. Nothing is read while no screen asks; a
 * member without `appointment:read` is never sent for the bookings, and a read that fails, or is
 * still out after {@link RX_FOLLOW_UP_WAIT_MS}, falls back to the file's date.
 */
export function useLoadRxFollowUp(): RxFollowUpLoad {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const access = useAppAccess();
  return async ({ after, file }) => {
    const contactId = file?.patient.contactId ?? '';
    const visits =
      access.isResolved && access.canCode('appointment:read') && contactId !== ''
        ? await withinFollowUpWait(
            queryClient.fetchQuery({
              queryKey: appointmentQueryKeys.person(organizationId, contactId),
              queryFn: () => fetchPersonAppointments(contactId),
              staleTime: 0,
            }),
            [],
          )
        : [];
    return rxFollowUpPrefill({
      visits,
      followUpAt: file?.patient.followUpAt ?? null,
      after,
    });
  };
}

/** The follow-up source {@link useRxFollowUpSource} hands back. */
export interface RxFollowUpSource {
  /**
   * The file is read and the person's bookings were read since this screen opened (or are not
   * the member's to read): {@link RxFollowUpSource.pick} answers from fresh data.
   */
  ready: boolean;
  /** The follow-up for a prescription of day `after`, from what is read now. */
  pick: (after: string) => string | null;
}

/**
 * Where a form's follow-up comes from while it is open (bug 190): the person's bookings — the
 * Visits tab's read, under its query key so it is shared and refreshed by every appointment
 * write, read again when the screen opens so a visit a colleague cancelled meanwhile is not
 * offered — and the file's follow-up date. A member without `appointment:read` is never sent for
 * the bookings: the file's date alone. A write made on one tap reads with
 * {@link useLoadRxFollowUp} instead.
 */
export function useRxFollowUpSource({
  file,
}: {
  /** The patient's file; `undefined` while it loads. */
  file: RxFollowUpFile | undefined;
}): RxFollowUpSource {
  const organizationId = useOrganizationId();
  const access = useAppAccess();
  const contactId = file?.patient.contactId ?? '';
  const readsVisits =
    access.isResolved && access.canCode('appointment:read') && contactId !== '';
  const visits = useAppQuery({
    queryKey: appointmentQueryKeys.person(organizationId, contactId),
    queryFn: () => fetchPersonAppointments(contactId),
    enabled: readsVisits && organizationId !== null,
    // A copy read before the screen opened may offer a visit cancelled since.
    refetchOnMount: 'always',
    // Quiet: without the bookings the file's date still answers.
    notifyOnError: false,
  });
  const visitsSettled = !visits.isFetching && (visits.isSuccess || visits.isError);
  const ready =
    file !== undefined && access.isResolved && (!readsVisits || visitsSettled);
  const readVisits = readsVisits && visits.isSuccess ? visits.data : [];
  const followUpAt = file?.patient.followUpAt ?? null;

  return {
    ready,
    pick: (after) => rxFollowUpPrefill({ visits: readVisits, followUpAt, after }),
  };
}
