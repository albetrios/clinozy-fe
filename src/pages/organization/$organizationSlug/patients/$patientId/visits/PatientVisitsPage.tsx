'use no memo';
// The Columns chooser reads the table's live column state through methods on
// objects that keep their identity; React Compiler memoisation would serve
// stale answers.

import { useTranslation } from 'react-i18next';

import { APPOINTMENT_STATUS_TONES } from '@/shared/app/app-tones.ts';
import { DataTableColumnChooser } from '@/shared/components/DataTableColumnChooser/index.ts';
import { usePersonAppointments } from '@/shared/hooks/useAppointments/index.ts';
import { useOwnBranchesOnly } from '@/shared/hooks/useOwnBranchesOnly/index.ts';

import { PatientSection } from '../shared/components/PatientSection/index.ts';
import {
  PATIENT_SECTION_TABLE_IDS,
  PATIENT_TABLE_KEYS,
  PATIENT_TABLE_NS,
  PatientSectionTable,
} from '../shared/components/PatientSectionTable/index.ts';
import { useSectionFailure } from '../shared/hooks/useSectionFailure/index.ts';
import { usePatientFileContext } from '../shared/patient-file-context.ts';
import { useVisitsTable } from './hooks/useVisitsTable/index.ts';
import { manifest } from './visits.manifest.ts';

/**
 * Patient file › Visits (KICKOFF §6.6 Section tables; H:4746;
 * `patient-file.md:34–46`): the person's bookings, newest first
 * (`GET /app/appointments?contact_id=`, every page) — ID · When · Offering ·
 * Doctor · Status with the status's start bar, "3 appointments" and "All
 * appointments loaded". "New appointment" opens the appointment form for this
 * person; a row opens nothing. A failed read says why, with "Try again" — never
 * "No appointments yet".
 */
export function PatientVisitsPage() {
  const { t } = useTranslation(PATIENT_TABLE_NS);
  const { patientId, file } = usePatientFileContext();
  const visits = usePersonAppointments(file?.patient.contactId, {
    notifyOnError: false,
  });
  const rows = visits.data ?? [];
  const branches = useOwnBranchesOnly(
    visits.isSuccess && rows.length === 0
      ? { list: 'appointments', contactId: file?.patient.contactId ?? '' }
      : null,
  );
  const failure = useSectionFailure(visits, {
    hasRows: rows.length > 0,
    listId: `patient-visits:${patientId}`,
  });
  const table = useVisitsTable(rows);

  return (
    <PatientSection
      section="visits"
      data-testid={manifest.testId}
      columns={
        <DataTableColumnChooser
          table={table}
          tableId={PATIENT_SECTION_TABLE_IDS.visits}
        />
      }
      className="flex flex-col"
    >
      <PatientSectionTable
        section="visits"
        table={table}
        loading={visits.isPending || branches.isPending}
        failure={failure}
        emptyTitle={
          branches.ownBranchesOnly
            ? t(PATIENT_TABLE_KEYS.visits.emptyAtYourBranch)
            : undefined
        }
        countLabel={
          rows.length > 0
            ? t(PATIENT_TABLE_KEYS.visits.count, { count: rows.length })
            : undefined
        }
        minWidth={760}
        rowTone={(row) => APPOINTMENT_STATUS_TONES[row.status]}
      />
    </PatientSection>
  );
}
