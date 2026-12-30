import { Suspense } from 'react';

import type { PatientFileSectionSlug } from '@/shared/app/patient-file-sections.ts';

import { PATIENT_FILE_SECTION_PAGES } from '../../../patient-id.sections.ts';

/**
 * The page of the file behind a file-level form (`usePatientFileDialog`'s `behind`). It waits for
 * its own code by itself: when a changed role puts another page behind an open form, the form
 * would otherwise wait with it, and start again without what was typed (bugs 45, 68).
 */
export function SectionBehindForm({ section }: { section: PatientFileSectionSlug }) {
  const Section = PATIENT_FILE_SECTION_PAGES[section];
  return (
    <Suspense fallback={null}>
      <Section />
    </Suspense>
  );
}
