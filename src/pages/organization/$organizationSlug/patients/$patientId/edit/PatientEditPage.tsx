import { useNavigate, useParams } from '@tanstack/react-router';

import { organizationPatients } from '@/lib/routes/patients-builders.ts';
import { PatientDrawer } from '@/shared/components/PatientDrawer/index.ts';
import { useIsStillAt } from '@/shared/hooks/useIsStillAt/index.ts';

import { SectionBehindForm } from '../shared/components/SectionBehindForm/index.ts';
import { usePatientFileDialog } from '../shared/hooks/usePatientFileDialog/index.ts';
import { usePatientFileContext } from '../shared/patient-file-context.ts';

/**
 * Edit patient — `/patients/$patientId/edit` (`S:34`; KICKOFF §6.6 Drawers):
 * the shared patient drawer in its edit mode over the section it opened from
 * (`?from=<section>`, AMBER A-F1), Clinical notes by default as the schema has
 * it. Saving or closing goes back to that section; Delete ("Delete this
 * record?") goes back to the Patients list. Without Patients edit the drawer
 * opens read-only.
 */
export function PatientEditPage() {
  const { organizationSlug = '' } = useParams({ strict: false });
  const navigate = useNavigate();
  const isStillAt = useIsStillAt();
  const { file } = usePatientFileContext();
  const { behind, back } = usePatientFileDialog();

  return (
    <>
      <SectionBehindForm section={behind} />
      {file ? (
        <PatientDrawer
          mode="edit"
          open
          patient={file.patient}
          onClose={back}
          onSaved={back}
          onDeleted={() => {
            if (isStillAt()) void navigate(organizationPatients(organizationSlug));
          }}
        />
      ) : null}
    </>
  );
}
