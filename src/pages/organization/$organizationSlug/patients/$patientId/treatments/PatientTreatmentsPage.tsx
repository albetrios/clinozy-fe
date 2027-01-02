'use no memo';
// The Columns chooser reads the table's live column state through methods on
// objects that keep their identity; React Compiler memoisation would serve
// stale answers.

import { useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import { organizationTreatmentEdit } from '@/lib/routes/patient-file-builders.ts';
import type { OfferingRecord } from '@/shared/api/app/offerings-contracts.ts';
import { patientName } from '@/shared/api/app/patients-contracts.ts';
import { doneSessionsOf } from '@/shared/api/app/treatment-sessions.ts';
import { fetchTreatment, treatmentQueryKeys } from '@/shared/api/app/treatments-api.ts';
import type { TreatmentRecord } from '@/shared/api/app/treatments-contracts.ts';
import { passesPatientFileGate } from '@/shared/app/patient-file-sections.ts';
import { DataTableColumnChooser } from '@/shared/components/DataTableColumnChooser/index.ts';
import type { ReadOnlyReason } from '@/shared/components/DrawerFooter/index.ts';
import { RecordDrawerPending } from '@/shared/components/RecordDrawer/index.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import { bookingBranchId } from '@/shared/forms/AppointmentForm/index.ts';
import { type AppAccess, useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useBookableTreatments } from '@/shared/hooks/useAppointments/index.ts';
import { useBranches } from '@/shared/hooks/useBranches/index.ts';
import { useBranchFilter } from '@/shared/hooks/useBranchFilter/index.ts';
import { useAppToday } from '@/shared/hooks/useClinicTimeZone/index.ts';
import { useOfferings } from '@/shared/hooks/useOfferings/index.ts';
import { useOpenedOnce } from '@/shared/hooks/useOpenedOnce/index.ts';
import { usePatientBoughtOfferings } from '@/shared/hooks/usePatientPackages/index.ts';
import { useRightLostNotice } from '@/shared/hooks/useRightLostNotice/index.ts';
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
import { useSectionFailure } from '../shared/hooks/useSectionFailure/index.ts';
import {
  useVisitFlowReturn,
  type VisitFlowReturn,
} from '../shared/hooks/useVisitFlowReturn/index.ts';
import { usePatientFileContext } from '../shared/patient-file-context.ts';
import {
  startingTemplate,
  TreatmentDrawer,
  TreatmentReverseConfirm,
  treatmentStartOf,
} from './components/TreatmentDrawer/index.ts';
import {
  type TreatmentRowAccess,
  useTreatmentRowActions,
} from './hooks/useTreatmentRowActions/index.ts';
import { useTreatmentsTable } from './hooks/useTreatmentsTable/index.ts';
import {
  TREATMENT_KEYS,
  TREATMENT_NS,
  TREATMENT_TEST_ID,
} from './treatments.constants.ts';
import { manifest } from './treatments.manifest.ts';

/** The offerings the clinic sells now, of every category. */
const soldOfferingIds = (catalogue: readonly OfferingRecord[]): ReadonlySet<string> =>
  new Set(catalogue.filter((offering) => offering.isActive).map(({ id }) => id));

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

/** A read that has answered — a failed one too, which then counts as none. */
const answered = (read: { isSuccess: boolean; isError: boolean }) =>
  read.isSuccess || read.isError;

/**
 * What New and Edit treatment start from — the patient's done sessions, what
 * they bought, the clinic's bookable treatments (`GET /app/offerings`), what a
 * new treatment starts on and the default doctor and therapist — null until
 * each has answered (a failed read too, so the drawer still opens). A new one
 * waits for a running refresh of the sessions and the purchases as well: it
 * starts on the purchase paid a moment ago.
 */
function useTreatmentDrawerData(
  patientId: string,
  { flow, editing }: { flow: VisitFlowReturn; editing: boolean },
) {
  const treatments = usePatientTreatments(patientId, { notifyOnError: false });
  const purchases = usePatientBoughtOfferings(patientId);
  const offerings = useBookableTreatments();
  const catalogue = useOfferings({ select: soldOfferingIds, notifyOnError: false });
  const sold = catalogue.data ?? null;
  const names = offerings.data ?? null;
  const sessions = doneSessionsOf(treatments.data ?? [], names);
  const [last] = sessions;
  const doctor = useDefaultStaff('doctor', last?.doctorId);
  const therapist = useDefaultStaff('therapist', last?.therapistId);
  const current = !(treatments.isFetching || purchases.isFetching);
  const opened = useOpenedOnce(
    [
      ...[treatments, purchases, offerings].map(answered),
      editing || current,
      flow.ready,
      doctor.ready,
      therapist.ready,
    ].every(Boolean),
  );
  if (!opened) return null;
  return {
    sessions,
    packages: purchases.data ?? [],
    packagesRead: purchases.isSuccess,
    names,
    sold,
    start: treatmentStartOf(flow.visit, {
      sessions,
      names,
      sold,
      purchases: purchases.data ?? null,
    }),
    template: startingTemplate(last),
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
  const today = useAppToday();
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
 * New or Edit treatment while what it starts from is read: the drawer's shell and skeleton — or
 * why the treatment could not be read, with "Try again".
 */
function TreatmentDrawerPending({
  editing,
  onClose,
  failure = null,
}: {
  editing: boolean;
  onClose: () => void;
  /** The treatment an edit opens could not be read. */
  failure?: LoadFailure | null;
}) {
  const { t } = useTranslation(TREATMENT_NS);
  return (
    <RecordDrawerPending
      open
      onClose={onClose}
      title={t(TREATMENT_KEYS.title[editing ? 'edit' : 'create'])}
      sub={t(TREATMENT_KEYS.sub)}
      recordLabel={t(TREATMENT_KEYS.record)}
      failure={failure}
      testId={TREATMENT_TEST_ID}
    />
  );
}

/** Whether the member may write this treatment — and when not, whether the role or the session says so. */
function writeGateOf(
  treatment: TreatmentRecord | null,
  access: TreatmentRowAccess,
): { writable: boolean; readOnlyReason: ReadOnlyReason } {
  if (!treatment) return { writable: access.canCreate, readOnlyReason: 'role' };
  const done = treatment.status === 'done';
  return {
    writable: done && access.canUpdate,
    readOnlyReason: !done && access.canUpdate ? 'locked' : 'role',
  };
}

/** Says so when the right to save the open treatment is taken away. */
function useTreatmentRightNotice(
  treatment: TreatmentRecord | null,
  access: TreatmentRowAccess,
) {
  const { t } = useTranslation(ERRORS_NS);
  // A reversed session is final for everyone: there is no right to lose.
  const changes = treatment?.status === 'done' ? access.canUpdate : undefined;
  useRightLostNotice(
    treatment ? changes : access.canCreate,
    t(ERRORS_KEYS.route.rightLost),
  );
}

/**
 * The branch a new session is at (bug 198): the open visit's, else the one a booking made now would
 * go to — the header's pick, else the member's main branch ({@link bookingBranchId}).
 */
function useSessionBranchId(flow: VisitFlowReturn): string | null {
  const { openBranches } = useBranches();
  // The header's open picks: a branch closed since it was picked is not one.
  const { branchIds: pickedBranchIds } = useBranchFilter();
  return flow.visit?.booking.branchId ?? bookingBranchId(openBranches, pickedBranchIds);
}

/**
 * New or Edit treatment — its skeleton until what it starts from is read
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
  useTreatmentRightNotice(treatment, access);
  const flow = useVisitFlowReturn();
  const data = useTreatmentDrawerData(patientId, { flow, editing: treatment !== null });
  const branchId = useSessionBranchId(flow);
  // The flow's visit is not read yet: its way back is known already.
  const leave = flow.visit || !flow.ready ? flow.backToFlow : onClose;
  if (!data)
    return <TreatmentDrawerPending editing={treatment !== null} onClose={leave} />;
  const done = treatment?.status === 'done';
  const checkInFor = treatment && done && access.canCheckIn ? treatment : null;
  return (
    <>
      <TreatmentDrawer
        treatment={treatment}
        patientId={patientId}
        {...data}
        branchId={branchId}
        {...writeGateOf(treatment, access)}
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
        onClose={leave}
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
 * failed read says why in the table, with "Try again".
 */
function TreatmentsTable(access: TreatmentRowAccess) {
  const { t } = useTranslation(PATIENT_TABLE_NS);
  const navigate = useNavigate();
  const { organizationSlug = '' } = useParams({ strict: false });
  const { patientId } = usePatientFileContext();
  const treatments = usePatientTreatments(patientId, { notifyOnError: false });
  const rows = treatments.data ?? [];
  const failure = useSectionFailure(treatments, {
    hasRows: rows.length > 0,
    listId: `patient-treatments:${patientId}`,
  });
  const table = useTreatmentsTable(rows);
  const [reversing, setReversing] = useState<TreatmentRecord | null>(null);
  const rowActions = useTreatmentRowActions({
    ...access,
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
      <PatientSectionTable
        section="treatments"
        table={table}
        loading={treatments.isPending}
        failure={failure}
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
      {route.failure ? (
        <TreatmentDrawerPending editing onClose={route.close} failure={route.failure} />
      ) : null}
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
