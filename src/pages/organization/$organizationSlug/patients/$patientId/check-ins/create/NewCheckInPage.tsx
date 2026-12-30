import { useSearch } from '@tanstack/react-router';
import { useState } from 'react';

import { appToday } from '@/shared/api/app/app-time.ts';
import { patientName } from '@/shared/api/app/patients-contracts.ts';
import { taskFollowOnOf } from '@/shared/app/task-follow-on.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useCloseTaskAfterForm } from '@/shared/hooks/useTaskFollowOn/index.ts';

import { validatePatientFeedbackSearch } from '../../patient-id.dialog-search.ts';
import { PATIENT_FILE_SECTION_PAGES } from '../../patient-id.sections.ts';
import { CheckInDrawer } from '../../shared/components/CheckInDrawer/index.ts';
import { usePatientFileDialog } from '../../shared/hooks/usePatientFileDialog/index.ts';
import { usePatientFileContext } from '../../shared/patient-file-context.ts';

/**
 * A new check-in — `/patients/$patientId/check-ins/create` (`S:44`; KICKOFF
 * §6.6 Drawers): the check-in drawer over the section it opened from
 * (`?from=`, Clinical notes by default), an aftercare one when `?treatment=`
 * names the treatment it follows, tied to `?appointment=` when a visit opened
 * it. Patients edit; anyone else lands back on the section with the
 * permission toast.
 */
export function NewCheckInPage() {
  // The route keeps the raw values (its search is typed only); parsed here.
  const search = validatePatientFeedbackSearch(useSearch({ strict: false }));
  const { patientId, file } = usePatientFileContext();
  const access = useAppAccess();
  const canEdit = access.isResolved ? access.can('patients', 'edit') : undefined;
  const { behind, back, isAllowed } = usePatientFileDialog({ canOpen: canEdit });
  const [today] = useState(() => appToday());
  const closeTask = useCloseTaskAfterForm();
  const Section = PATIENT_FILE_SECTION_PAGES[behind];

  return (
    <>
      <Section />
      {file && isAllowed ? (
        <CheckInDrawer
          patientId={patientId}
          patientName={patientName(file.patient)}
          checkIn={null}
          appointmentId={search.appointment ?? null}
          treatmentId={search.treatment ?? null}
          today={today}
          onSaved={() =>
            closeTask(taskFollowOnOf(search), { contactId: file.patient.contactId })
          }
          onClose={back}
        />
      ) : null}
    </>
  );
}
