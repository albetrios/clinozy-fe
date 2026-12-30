import { useTranslation } from 'react-i18next';

import {
  addAllergies,
  PATIENT_ALLERGY_LIMITS,
  type PatientAllergies,
} from '@/shared/api/app/patient-allergies.ts';

import { ALLERGIES_KEYS, ALLERGIES_NS } from './allergies-input.constants.ts';

/** Why the typed text cannot join the list, in words — "Up to 30 allergies" — or null when it can. */
export function useAllergyProblem(): (
  allergies: PatientAllergies,
  draft: string,
) => string | null {
  const { t } = useTranslation(ALLERGIES_NS);
  return (allergies, draft) => {
    const { problem } = addAllergies(allergies, draft);
    if (problem === null) return null;
    const max =
      problem === 'tooLong'
        ? PATIENT_ALLERGY_LIMITS.characters
        : PATIENT_ALLERGY_LIMITS.items;
    return t(ALLERGIES_KEYS.problems[problem], { max });
  };
}
