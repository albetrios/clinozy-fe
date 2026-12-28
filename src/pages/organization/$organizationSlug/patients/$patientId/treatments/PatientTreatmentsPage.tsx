'use no memo';
// The Columns chooser reads the table's live column state through methods on
// objects that keep their identity; React Compiler memoisation would serve
// stale answers.

import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { organizationTreatmentEdit } from '@/lib/routes/patient-file-builders.ts';
import { appToday } from '@/shared/api/app/app-time.ts';
import { patientName } from '@/shared/api/app/patients-contracts.ts';
import { fetchTreatment, treatmentQueryKeys } from '@/shared/api/app/treatments-api.ts';
import type { TreatmentRecord } from '@/shared/api/app/treatments-contracts.ts';
import type { VisitRecord } from '@/shared/api/app/visits-contracts.ts';
import { passesPatientFileGate } from '@/shared/app/patient-file-sections.ts';
import { DataTableColumnChooser } from '@/shared/components/DataTableColumnChooser/index.ts';
import { RetryError } from '@/shared/components/RetryError/index.ts';
import { type AppAccess, useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useBookableTreatments } from '@/shared/hooks/useAppointments/index.ts';
import { usePatientBoughtOfferings } from '@/shared/hooks/usePatientPackages/index.ts';
import { usePatientTreatments } from '@/shared/hooks/useTreatments/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { CheckInDrawer } from '../shared/components/CheckInDrawer/index.ts';
import { PatientSection } from '../shared/components/PatientSection/index.ts';
import {
  PATIENT_SECTION_TABLE_IDS,
  PATIENT_TABLE_KEYS,
  PATIENT_TABLE_NS,
  PatientSectionTable,
} from '../shared/components/PatientSectionTable/index.ts';
import { useDefaultStaff } from '../shared/components/PatientStaffPicker/index.ts';
import { usePatientRecordRoute } from '../shared/hooks/usePatientRecordRoute/index.ts';
import { useVisitFlowReturn } from '../shared/hooks/useVisitFlowReturn/index.ts';
import { usePatientFileContext } from '../shared/patient-file-context.ts';
import {
  bookedTreatmentOf,
  offeringNamed,
  startingTemplate,
  TreatmentDrawer,
  TreatmentReverseConfirm,
} from './components/TreatmentDrawer/index.ts';
import {
  type TreatmentRowAccess,
  useTreatmentRowActions,
} from './hooks/useTreatmentRowActions/index.ts';
import { useTreatmentsTable } from './hooks/useTreatmentsTable/index.ts';
import { TREATMENT_KEYS, TREATMENT_NS } from './treatments.constants.ts';
import { manifest } from './treatments.manifest.ts';

/**
 * The member's treatment gates, from the codes in force (a View-as preview's too): recording one
 * (`patient_treatment:create`), changing or reversing one (`patient_treatment:update`), and
 * logging a check-in (Patients Edit).
 */
function treatmentAccessOf(access: AppAccess): TreatmentRowAccess {
  if (!access.isResolved)
    return { canCreate: false, canUpdate: false, canCheckIn: false };
  const canCreate = passesPatientFileGate(access, 'treatments');
  return {
    canCreate,
    canUpdate: access.canCode('patient_treatment:update'),
    canCheckIn: access.can('patients', 'edit'),
  };
}

/** True from the first moment `ready` holds: a later refresh never closes what it opened. */
function useOpenedOnce(ready: boolean): boolean {
  const [opened, setOpened] = useState(false);
  if (ready && !opened) setOpened(true);
  return opened || ready;
}

/** A read that has answered — a failed one too, which then counts as none. */
const answered = (read: { isSuccess: boolean; isError: boolean }) =>
  read.isSuccess || read.isError;

/**
 * What New and Edit treatment start from — the patient's last session (a
 * reversed one does not count), what they bought, the clinic's bookable
 * treatments (`GET /app/offerings`), what the open visit was booked for and the
 * default doctor and therapist — null until each has answered (a failed read
 * counts as none, so the drawer still opens). The sessions and the purchases
 * are waited for even when a copy is held: a new session starts on the purchase
 * paid a moment ago.
 */
function useTreatmentDrawerData(patientId: string, visit: VisitRecord | null) {
  const treatments = usePatientTreatments(patientId, { notifyOnError: false });
  const purchases = usePatientBoughtOfferings(patientId);
  const offerings = useBookableTreatments();
  const names = offerings.data ?? [];
  const lastDone = treatments.data?.find((treatment) => treatment.status === 'done');
  // A session saved by its name alone goes on as the treatment of that name.
  const last = lastDone && {
    ...lastDone,
    offeringId: lastDone.offeringId ?? offeringNamed(names, lastDone.name),
  };
  const doctor = useDefaultStaff('doctor', last?.doctorId);
  const therapist = useDefaultStaff('therapist', last?.therapistId);
  const reads = [treatments, purchases, offerings];
  const opened = useOpenedOnce(
    [
      ...reads.map(answered),
      !treatments.isFetching,
      !purchases.isFetching,
      doctor.ready,
      therapist.ready,
    ].every(Boolean),
  );
  if (!opened) return null;
  const packages = purchases.data ?? [];
  return {
    last,
    packages,
    names,
    booked: visit
      ? bookedTreatmentOf(visit, {
          sessions: treatments.data ?? [],
          names,
          purchases: packages,
        })
      : null,
    staff: { doctorId: doctor.id, therapistId: therapist.id },
  };
}

/**
 * An edit's ⚡ "Log check-in" (`patient-file.md:278, 291`): the aftercare
 * check-in for this treatment, stacked over its drawer; Back returns to the
 * treatment, whose feedback line then names the check-in. An aftercare
 * check-in follows the treatment (`treatmentId`) and is taken at no visit, so
 * it carries no booking — `appointmentId` names the visit a "Visit check-in"
 * is taken at — as the row's "Check-in" and the aftercare call's "Doing well"
 * write it.
 */
function TreatmentCheckIn({
  treatment,
  onClose,
}: {
  treatment: TreatmentRecord;
  onClose: () => void;
}) {
  const { patientId, file } = usePatientFileContext();
  const [today] = useState(() => appToday());
  if (!file) return null;
  return (
    <CheckInDrawer
      patientId={patientId}
      patientName={patientName(file.patient)}
      checkIn={null}
      appointmentId={null}
      treatmentId={treatment.id}
      today={today}
      stacked
      onClose={onClose}
    />
  );
}

/**
 * New or Edit treatment, once what it starts from is read
 * (`useTreatmentDrawerData`): writable by the member's gate on a session still
 * done; a reversed one reads only. An edit offers "Log check-in" to a member
 * who may check in. Opened from the visit flow (`?visit=open`) with a visit
 * open, a new one is the visit's session — it starts on the treatment the visit was booked for —
 * moves the visit on, and closes back to the flow.
 */
function TreatmentDrawerHost({
  treatment,
  access,
  onClose,
}: {
  /** The treatment an edit opens; null for a new one. */
  treatment: TreatmentRecord | null;
  access: TreatmentRowAccess;
  onClose: () => void;
}) {
  const { patientId } = usePatientFileContext();
  const [checkingIn, setCheckingIn] = useState(false);
  const flow = useVisitFlowReturn();
  const data = useTreatmentDrawerData(patientId, flow.visit);
  if (!(data && flow.ready)) return null;
  const done = treatment?.status === 'done';
  const checkInFor = treatment && done && access.canCheckIn ? treatment : null;
  return (
    <>
      <TreatmentDrawer
        treatment={treatment}
        patientId={patientId}
        last={data.last}
        packages={data.packages}
        names={data.names}
        booked={data.booked}
        staff={data.staff}
        template={startingTemplate(data.last)}
        writable={treatment ? done && access.canUpdate : access.canCreate}
        canReverse={done && access.canUpdate}
        onLogCheckIn={checkInFor ? () => setCheckingIn(true) : undefined}
        visit={
          flow.visit
            ? {
                appointmentId: flow.visit.appointmentId,
                onWritten: () => flow.advanceAfter('treatment'),
              }
            : undefined
        }
        onClose={flow.visit ? flow.backToFlow : onClose}
      />
      {checkingIn && checkInFor ? (
        <TreatmentCheckIn treatment={checkInFor} onClose={() => setCheckingIn(false)} />
      ) : null}
    </>
  );
}

/**
 * The Treatments table (KICKOFF §6.6 Section tables; H:4754) in the section:
 * the patient's sessions newest first (`GET …/treatments`, every page) with
 * their latest check-in, a row opening Edit treatment (read-only without the
 * gate, or once reversed), its actions, and "Reverse this treatment?"; a
 * failed read says so in place, with Retry.
 */
function TreatmentsTable(access: TreatmentRowAccess) {
  const { t } = useTranslation([PATIENT_TABLE_NS, ERRORS_NS]);
  const navigate = useNavigate();
  const { organizationSlug = '' } = useParams({ strict: false });
  const { patientId } = usePatientFileContext();
  // The section shows its own failure (RetryError) below.
  const treatments = usePatientTreatments(patientId, { notifyOnError: false });
  const purchases = usePatientBoughtOfferings(patientId);
  const rows = treatments.data ?? [];
  const table = useTreatmentsTable(rows);
  const [reversing, setReversing] = useState<TreatmentRecord | null>(null);
  const rowActions = useTreatmentRowActions({
    ...access,
    purchases: purchases.isPending ? null : (purchases.data ?? []),
    onReverse: setReversing,
  });

  return (
    <PatientSection
      section="treatments"
      data-testid={manifest.testId}
      columns={
        <DataTableColumnChooser
          table={table}
          tableId={PATIENT_SECTION_TABLE_IDS.treatments}
        />
      }
      className="flex flex-col"
    >
      {treatments.isError && !treatments.data ? (
        <RetryError
          message={t(ERRORS_KEYS.frontend.query.loadFailed, { ns: ERRORS_NS })}
          onRetry={() => void treatments.refetch()}
          isRetrying={treatments.isFetching}
        />
      ) : (
        <PatientSectionTable
          section="treatments"
          table={table}
          loading={treatments.isPending}
          countLabel={
            rows.length > 0
              ? t(PATIENT_TABLE_KEYS.treatments.count, { count: rows.length })
              : undefined
          }
          minWidth={1260}
          onRowClick={(row) =>
            void navigate(organizationTreatmentEdit(organizationSlug, patientId, row.id))
          }
          rowActions={rowActions}
        />
      )}
      {reversing ? (
        <TreatmentReverseConfirm
          treatment={reversing}
          open
          onOpenChange={(open) => {
            if (!open) setReversing(null);
          }}
          onReversed={() => setReversing(null)}
        />
      ) : null}
    </PatientSection>
  );
}

/**
 * Patient file › Treatments (KICKOFF §6.6; H:4754; `patient-file.md:48–57`):
 * the section's table in the file's content column and its URL-driven
 * dialogs (`S:38–39`): New treatment and Edit treatment (show = edit), on
 * clinozy-be (`/app/patients/:patient_id/treatments`, api-integration §5.4).
 * Recording one is `patient_treatment:create`, changing or reversing it
 * `patient_treatment:update`; anyone else reads it.
 */
export function PatientTreatmentsPage() {
  const { t } = useTranslation(TREATMENT_NS);
  const { treatmentId } = useParams({ strict: false });
  const { patientId } = usePatientFileContext();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const appAccess = useAppAccess();
  const access = treatmentAccessOf(appAccess);
  const route = usePatientRecordRoute<TreatmentRecord>({
    section: 'treatments',
    id: treatmentId,
    queryKey: (id) => treatmentQueryKeys.detail(organizationId, patientId, id),
    fetchRecord: (id) => fetchTreatment(patientId, id),
    recordLabel: t(TREATMENT_KEYS.record),
    canCreate: appAccess.isResolved ? access.canCreate : undefined,
  });
  const editing = route.mode === 'edit' ? route.record : undefined;

  return (
    <>
      <TreatmentsTable {...access} />
      {appAccess.isResolved && (route.mode === 'create' || editing) ? (
        <TreatmentDrawerHost
          key={editing?.id ?? 'new'}
          treatment={editing ?? null}
          access={access}
          onClose={route.close}
        />
      ) : null}
    </>
  );
}
