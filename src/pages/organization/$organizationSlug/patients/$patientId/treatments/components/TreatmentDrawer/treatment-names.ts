import {
  type AppointmentTreatment,
  treatmentsSoldAt,
} from '@/shared/api/app/appointments-contracts.ts';

/**
 * The treatments the name field offers (bug 198): a new session's only those sold at its branch —
 * the visit's, else the header's — as the appointment form and the bill list them; an edit's every
 * one, so an old session keeps its treatment. No branch known holds none back.
 */
export function namesOffered(
  names: readonly AppointmentTreatment[],
  { branchId, editing }: { branchId: string | null; editing: boolean },
): readonly AppointmentTreatment[] {
  return editing ? names : treatmentsSoldAt(names, branchId);
}
