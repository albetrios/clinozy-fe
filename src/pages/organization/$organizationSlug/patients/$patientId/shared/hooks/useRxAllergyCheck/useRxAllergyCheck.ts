import { useLoadPatientFile } from '@/shared/hooks/usePatientFile/index.ts';
import { useLoadRxMedicines } from '@/shared/hooks/usePrescriptions/index.ts';

import { usePatientFileContext } from '../../patient-file-context.ts';
import {
  type RxAllergyLine,
  type RxAllergyMatch,
  rxAllergyMatches,
} from '../../rx-allergy.ts';

/** What the check found: nothing to warn about, the first match, or a read it needed failed. */
export type RxAllergyCheck =
  { state: 'clear' } | { state: 'matches'; match: RxAllergyMatch } | { state: 'unread' };

/**
 * The allergy guard for medicines written without the prescription drawer (bug 69, PF22): a kit
 * in the visit flow, a copy. The patient's allergies are read now, not from the screen — a
 * colleague may have just written one — and, for an allergic patient, the store's compositions.
 * `unread` is never taken for clear. A member who may not see the allergies is told nothing.
 */
export function useRxAllergyCheck(): (
  lines: readonly RxAllergyLine[],
) => Promise<RxAllergyCheck> {
  const { patientId } = usePatientFileContext();
  const loadFile = useLoadPatientFile();
  const loadMedicines = useLoadRxMedicines();
  return async (lines) => {
    const file = await loadFile(patientId).catch(() => null);
    if (!file) return { state: 'unread' };
    const { allergies } = file.patient;
    if (!allergies?.length) return { state: 'clear' };
    const medicines = await loadMedicines().catch(() => null);
    // The names alone can match too, without the store's compositions
    const [match] = rxAllergyMatches(lines, medicines ?? [], allergies);
    if (match) return { state: 'matches', match };
    return { state: medicines ? 'clear' : 'unread' };
  };
}
