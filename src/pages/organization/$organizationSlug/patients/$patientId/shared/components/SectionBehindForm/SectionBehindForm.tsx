import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';

import { useRetryableLazy } from '@/lib/lazy-module.ts';
import type { PatientFileSectionSlug } from '@/shared/app/patient-file-sections.ts';
import { SectionErrorBoundary } from '@/shared/components/WidgetErrorBoundary/index.ts';

import { PATIENT_FILE_SECTION_CODE } from '../../../patient-id.sections.ts';
import { PATIENT_FILE_KEYS, PATIENT_FILE_NS } from '../../patient-file.constants.ts';

/**
 * The page of the file behind a file-level form (`usePatientFileDialog`'s `behind`). It waits for
 * its own code by itself: when a changed role puts another page behind an open form, the form
 * would otherwise wait with it, and start again without what was typed (bugs 45, 68). So too when
 * the page throws or its code cannot be downloaded: it says so in its own place, with a retry.
 */
export function SectionBehindForm({ section }: { section: PatientFileSectionSlug }) {
  const { t } = useTranslation(PATIENT_FILE_NS);
  const { Component: Section, retry } = useRetryableLazy(
    PATIENT_FILE_SECTION_CODE[section],
  );
  return (
    <Suspense fallback={null}>
      <SectionErrorBoundary
        key={section}
        title={t(PATIENT_FILE_KEYS.sections[section])}
        testId="patient-section-behind-error"
        onReset={retry}
      >
        <Section />
      </SectionErrorBoundary>
    </Suspense>
  );
}
