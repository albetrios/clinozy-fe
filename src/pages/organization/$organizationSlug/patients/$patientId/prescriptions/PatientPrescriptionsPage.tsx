'use no memo';
// The Columns chooser reads the table's live column state through methods on
// objects that keep their identity; React Compiler memoisation would serve
// stale answers.

import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { organizationPrescriptionEdit } from '@/lib/routes/patient-file-builders.ts';
import {
  fetchPrescription,
  prescriptionQueryKeys,
} from '@/shared/api/app/prescriptions-api.ts';
import type {
  PrescriptionKit,
  PrescriptionRecord,
} from '@/shared/api/app/prescriptions-contracts.ts';
import { DataTableColumnChooser } from '@/shared/components/DataTableColumnChooser/index.ts';
import { RecordDrawerPending } from '@/shared/components/RecordDrawer/index.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppToday } from '@/shared/hooks/useClinicTimeZone/index.ts';
import { useOpenedOnce } from '@/shared/hooks/useOpenedOnce/index.ts';
import {
  usePatientPrescriptions,
  usePrescriptionAccess,
  usePrescriptionKits,
  useRxCatalog,
} from '@/shared/hooks/usePrescriptions/index.ts';
import { useRightLostNotice } from '@/shared/hooks/useRightLostNotice/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import {
  type PatientRxCreateSearch,
  validatePatientRxCreateSearch,
} from '../patient-id.dialog-search.ts';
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
import { useVisitFlowReturn } from '../shared/hooks/useVisitFlowReturn/index.ts';
import { usePatientFileContext } from '../shared/patient-file-context.ts';
import {
  PrescriptionDrawer,
  type PrescriptionDrawerAccess,
  type PrescriptionDrawerProps,
  RxDeleteConfirm,
} from './components/PrescriptionDrawer/index.ts';
import { RxPrintPreview, useRxSheet } from './components/RxPrintPreview/index.ts';
import { usePrescriptionRowActions } from './hooks/usePrescriptionRowActions/index.ts';
import { usePrescriptionsTable } from './hooks/usePrescriptionsTable/index.ts';
import { RX_KEYS, RX_NS, RX_TEST_IDS } from './prescriptions.constants.ts';
import { manifest } from './prescriptions.manifest.ts';

/** No earlier prescriptions to repeat. */
const NO_PRESCRIPTIONS: readonly PrescriptionRecord[] = [];

/** The print preview, once the sheet's patient, doctor, clinic and branch are read — or why not. */
function RxPreview({
  prescription,
  onClose,
}: {
  prescription: PrescriptionRecord;
  onClose: () => void;
}) {
  const { sheet, failure } = useRxSheet(prescription);
  if (failure) return <RxDrawerUnread mode="view" failure={failure} onClose={onClose} />;
  if (!sheet) return null;
  return <RxPrintPreview prescription={prescription} sheet={sheet} onClose={onClose} />;
}

/**
 * The prescription — or what its drawer starts from — could not be read: the drawer's shell says
 * why, with "Try again", and shows its skeleton while it is read again.
 */
function RxDrawerUnread({
  mode,
  failure,
  onClose,
}: {
  mode: 'create' | 'edit' | 'view';
  failure: LoadFailure | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(RX_NS);
  const record = t(RX_KEYS.record);
  return (
    <RecordDrawerPending
      open
      onClose={onClose}
      title={mode === 'view' ? record : t(RX_KEYS.title[mode])}
      recordLabel={record}
      failure={failure}
      testId={mode === 'view' ? RX_TEST_IDS.preview : RX_TEST_IDS.drawer}
    />
  );
}

/** What a new prescription starts with: a smart note's medicines, or a visit's kit (bug 69). */
function newRxStart(
  prescription: PrescriptionRecord | null,
  search: PatientRxCreateSearch,
  kits: readonly PrescriptionKit[] = [],
): Pick<PrescriptionDrawerProps, 'medicines' | 'kitItems' | 'isKitMissing'> {
  if (prescription) return {};
  const kit = kits.find((one) => one.id === search.kit);
  return {
    medicines: search.medicines,
    kitItems: kit?.items,
    isKitMissing: search.kit !== undefined && !kit,
  };
}

/**
 * What the drawer starts from: the patient's prescriptions, the medicines, the member's kits and
 * the default doctor. Once all have answered (and the visit, `ready`) it is `opened` for good:
 * read again behind the form — a changed role — none of them closes it.
 */
function useRxDrawerData(
  patientId: string,
  { writes, ready }: { writes: boolean; ready: boolean },
) {
  const history = usePatientPrescriptions(patientId, { notifyOnError: false });
  const failure = useSectionFailure(history, {
    hasRows: history.data !== undefined,
    listId: `patient-prescriptions:${patientId}`,
  });
  const catalog = useRxCatalog(patientId);
  // The compositions go with the right to read them: what they matched is checked by name alone now.
  const { readsMedicines } = usePrescriptionAccess();
  const hasLostStore = useOpenedOnce(readsMedicines) && !readsMedicines;
  // A member's kits list for a member who writes (`patient_prescription:create`).
  const kits = usePrescriptionKits({ enabled: writes });
  const doctor = useDefaultStaff('doctor', history.data?.[0]?.doctorId);
  const kitsReady = !(writes && kits.isPending);
  const opened = useOpenedOnce(
    history.data !== undefined && doctor.ready && ready && kitsReady,
  );
  return {
    opened,
    failure: opened ? null : failure,
    history: history.data ?? NO_PRESCRIPTIONS,
    catalog: catalog.data,
    isStoreUnread: catalog.isStoreUnread || hasLostStore,
    kits: kits.data ?? [],
    doctorId: doctor.id,
  };
}

/** Says so when the right to write the open prescription is taken away. */
function useRxRightNotice(
  prescription: PrescriptionRecord | null,
  access: PrescriptionDrawerAccess,
) {
  const { t } = useTranslation(RX_NS);
  // An approved prescription is final for everyone: there is no right to lose.
  const changes = prescription?.status === 'draft' ? access.approves : undefined;
  useRightLostNotice(prescription ? changes : access.writes, t(RX_KEYS.rightLost));
}

/**
 * New or Edit prescription, once the patient's prescriptions, the medicines, the member's kits
 * and the default doctor are read — with the patient's allergies from the file for the
 * composer's guard (feat-prescription-composer D8); a new one opened from a smart note starts with the
 * medicines it named (`?medicines=`, AMBER A-F5). Opened from the visit flow (`?visit=open`)
 * with a visit open, a new one is written at that visit and closes back to the flow. Without the
 * earlier prescriptions it says why in the drawer, with "Try again". Once open it stays: what it
 * started from may be read again behind it (a changed role), and a member who may no longer
 * write is told so over the form, view only.
 */
function RxDrawerHost({
  prescription,
  access,
  onClose,
}: {
  /** The prescription an edit opens; null for a new one. */
  prescription: PrescriptionRecord | null;
  access: PrescriptionDrawerAccess;
  onClose: () => void;
}) {
  const { patientId, file } = usePatientFileContext();
  // New prescription's route keeps the raw values (typed only); parsed here.
  const search = validatePatientRxCreateSearch(useSearch({ strict: false }));
  const today = useAppToday();
  const flow = useVisitFlowReturn();
  const data = useRxDrawerData(patientId, { writes: access.writes, ready: flow.ready });
  const leave = flow.visit ? flow.backToFlow : onClose;
  useRxRightNotice(prescription, access);
  if (data.failure) {
    return (
      <RxDrawerUnread
        mode={prescription ? 'edit' : 'create'}
        failure={data.failure}
        onClose={leave}
      />
    );
  }
  if (!(file && data.opened)) return null;
  return (
    <PrescriptionDrawer
      prescription={prescription}
      patient={file.patient}
      history={data.history}
      catalog={data.catalog}
      isStoreUnread={data.isStoreUnread}
      kits={data.kits}
      defaultDoctorId={data.doctorId}
      access={access}
      today={today}
      {...newRxStart(prescription, search, data.kits)}
      visit={
        flow.visit
          ? {
              appointmentId: flow.visit.appointmentId,
              fromToday: flow.fromToday,
              onWritten: () => flow.advanceAfter('prescription'),
            }
          : undefined
      }
      onClose={leave}
    />
  );
}

/**
 * The Prescriptions table (KICKOFF §6.6 Section tables; H:4753) in the
 * section: the patient's prescriptions newest first, a row opening Edit
 * prescription (read-only once approved, or without the gate), its actions,
 * and "Delete this prescription?" — or why it could not be read, with "Try again".
 */
function PrescriptionsTable({ access }: { access: PrescriptionDrawerAccess }) {
  const { t } = useTranslation(PATIENT_TABLE_NS);
  const navigate = useNavigate();
  const { organizationSlug = '' } = useParams({ strict: false });
  const { patientId, viewable } = usePatientFileContext();
  // Read once the member's sections are known (`patient_prescription:read`).
  const prescriptions = usePatientPrescriptions(patientId, {
    enabled: viewable.includes('prescriptions'),
    notifyOnError: false,
  });
  const rows = prescriptions.data ?? [];
  const failure = useSectionFailure(prescriptions, {
    hasRows: rows.length > 0,
    listId: `patient-prescriptions:${patientId}`,
  });
  const table = usePrescriptionsTable(rows);
  const [deleting, setDeleting] = useState<PrescriptionRecord | null>(null);
  const rowActions = usePrescriptionRowActions({ ...access, onDelete: setDeleting });

  return (
    <PatientSection
      section="prescriptions"
      data-testid={manifest.testId}
      columns={
        <DataTableColumnChooser
          table={table}
          tableId={PATIENT_SECTION_TABLE_IDS.prescriptions}
        />
      }
      className="flex flex-col"
    >
      <PatientSectionTable
        section="prescriptions"
        table={table}
        loading={prescriptions.isPending}
        failure={failure}
        countLabel={
          rows.length > 0
            ? t(PATIENT_TABLE_KEYS.prescriptions.count, { count: rows.length })
            : undefined
        }
        minWidth={1100}
        onRowClick={(row) =>
          void navigate(organizationPrescriptionEdit(organizationSlug, patientId, row.id))
        }
        rowActions={rowActions}
      />
      {deleting ? (
        <RxDeleteConfirm
          prescription={deleting}
          open
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
          onDeleted={() => setDeleting(null)}
        />
      ) : null}
    </PatientSection>
  );
}

/**
 * Patient file › Prescriptions (KICKOFF §6.6; H:4753; `patient-file.md:34–46`)
 * on clinozy-be (`/app/patients/:patient_id/prescriptions`, §5.4): the
 * section's table in the file's content column and its URL-driven dialogs
 * (`S:35–37`): New prescription, the print preview, Edit prescription. Writing
 * one is `patient_prescription:create`; an approver (`…:update`) saves and
 * approves (Q19); anyone else reads it.
 */
export function PatientPrescriptionsPage() {
  const { t } = useTranslation(RX_NS);
  const { prescriptionId } = useParams({ strict: false });
  const { patientId } = usePatientFileContext();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const appAccess = useAppAccess();
  const rx = usePrescriptionAccess();
  const access: PrescriptionDrawerAccess = {
    writes: rx.writes,
    approves: rx.approves,
    deletes: rx.deletes,
    editsPatient: appAccess.canCode('patient:update'),
    sells: appAccess.isResolved && appAccess.can('medical', 'create'),
  };
  const route = usePatientRecordRoute<PrescriptionRecord>({
    section: 'prescriptions',
    id: prescriptionId,
    queryKey: (id) => prescriptionQueryKeys.detail(organizationId, patientId, id),
    fetchRecord: (id) => fetchPrescription({ patientId, prescriptionId: id }),
    recordLabel: t(RX_KEYS.record),
    canCreate: rx.resolved ? rx.writes : undefined,
  });
  const editing = route.mode === 'edit' ? route.record : undefined;

  return (
    <>
      <PrescriptionsTable access={access} />
      {rx.resolved && (route.mode === 'create' || editing) ? (
        <RxDrawerHost
          key={editing?.id ?? 'new'}
          prescription={editing ?? null}
          access={access}
          onClose={route.close}
        />
      ) : null}
      {route.failure ? (
        <RxDrawerUnread
          mode={route.mode === 'edit' ? 'edit' : 'view'}
          failure={route.failure}
          onClose={route.close}
        />
      ) : null}
      {route.mode === 'view' && route.record ? (
        <RxPreview prescription={route.record} onClose={route.close} />
      ) : null}
    </>
  );
}
