import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';
import { kebabCase } from '@/lib/kebab-case.ts';

import type { ClinicalField } from '../shared/patient-clinical.ts';

/** Clinical notes read the patient file's namespace. */
export const CLINICAL_NS = I18N_NAMESPACES.patientFile;

/** The chip cards' copy (`patient-file.md:52–56`), verbatim. */
export const CLINICAL_KEYS = {
  titles: {
    complaints: 'clinical.titles.complaints',
    diagnosis: 'clinical.titles.diagnosis',
    treatmentSuggestions: 'clinical.titles.treatmentSuggestions',
    futureSuggestions: 'clinical.titles.futureSuggestions',
  },
  /** "1 new" (plural). */
  newCount: 'clinical.newCount',
  newHint: 'clinical.newHint',
  empty: 'clinical.empty',
  placeholder: 'clinical.placeholder',
  /** "Add Complaints" — the input's name. */
  add: 'clinical.add',
  /** "Remove Tanning on face". */
  remove: 'clinical.remove',
  /** "Tanning on face removed" — its toast, with Undo (Q24). */
  removed: 'clinical.removed',
} as const satisfies Record<string, unknown>;

/** Clinical notes' test ids. */
export const OVERVIEW_TEST_IDS = {
  /** `clinical-card-complaints`, `…-treatment-suggestions`. */
  chipCard: (field: ClinicalField) => `clinical-card-${kebabCase(field)}`,
} as const;
