import { useTranslation } from 'react-i18next';

import type { PatientAllergies } from '@/shared/api/app/patient-allergies.ts';
import {
  ALLERGIES_KEYS,
  ALLERGIES_NS,
  AllergiesRead,
} from '@/shared/components/AllergiesInput/index.ts';

/**
 * The patient's allergies above About (bug 69): each in the danger tone, "No known allergies" once
 * somebody asked, or "Not asked yet". Nothing at all for a member who may not see them.
 */
export function RailAllergies({ allergies }: { allergies: PatientAllergies }) {
  const { t } = useTranslation(ALLERGIES_NS);
  if (allergies.state === 'hidden') return null;
  const title = t(ALLERGIES_KEYS.label);
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-2 px-(--table-pad-x) pt-3.5 pb-1"
    >
      <span className="text-micro text-muted-foreground font-semibold tracking-wider uppercase">
        {title}
      </span>
      <AllergiesRead allergies={allergies} testId="patient-rail-allergies" />
    </section>
  );
}
