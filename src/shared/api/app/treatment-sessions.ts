import {
  type AppointmentTreatment,
  comparableName,
  offeringNamed,
} from './appointments-contracts.ts';
import { TREATMENT_LIMITS, type TreatmentRecord } from './treatments-contracts.ts';

/*
 * Counting a patient's sessions of one treatment. On a package the server numbers a session (it
 * may hand out a number a reversed one freed); off a package the website does, here.
 */

/** The clinic's bookable treatments, as far as a name and an offering go. */
export type TreatmentNames = readonly Pick<AppointmentTreatment, 'id' | 'name'>[];

/** A treatment: its offering, or its name alone when it is on no list. */
export interface TreatmentNamed {
  offeringId: string | null;
  name: string;
}

/**
 * Whether a session was of this treatment: of its offering, or of its name alone — one recorded
 * while the offering was off the clinic's list, or its list unread, carries no offering.
 */
export const isSessionOf = (
  row: TreatmentRecord,
  { offeringId, name }: TreatmentNamed,
): boolean =>
  offeringId !== null && row.offeringId !== null
    ? row.offeringId === offeringId
    : comparableName(row.name) === comparableName(name);

/**
 * The patient's done sessions, newest first — a reversed one does not count, and one saved by its
 * name alone goes on as the treatment of that name on the clinic's list.
 */
export function doneSessionsOf(
  sessions: readonly TreatmentRecord[],
  names: TreatmentNames | null,
): TreatmentRecord[] {
  return sessions
    .filter((row) => row.status === 'done')
    .map((row) => ({
      ...row,
      offeringId: row.offeringId ?? offeringNamed(names ?? [], row.name),
    }));
}

/**
 * A new session's number: one above the highest of that treatment's last series — the last
 * session's package, or none — and of its sessions on no package, so it repeats none of them;
 * else 1. The last session alone does not say: it may hold a freed, lower number.
 */
export function sessionNumberOf(
  sessions: readonly TreatmentRecord[],
  treatment: TreatmentNamed,
): number {
  const done = sessions.filter((row) => isSessionOf(row, treatment));
  const series = done.filter(
    (row) => row.packageId === null || row.packageId === done[0]?.packageId,
  );
  const highest = Math.max(0, ...series.map((row) => row.sessionNumber));
  return Math.min(TREATMENT_LIMITS.session.max, highest + 1);
}
