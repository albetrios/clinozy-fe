import { Outlet, useParams, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { organizationPatientCreate } from '@/lib/routes/patients-builders.ts';
import type { PatientRow, PatientView } from '@/shared/api/app/patients-contracts.ts';
import { patientName } from '@/shared/api/app/patients-contracts.ts';
import {
  type AppCommandNavigation,
  appCommandNavigation,
} from '@/shared/app/app-command-targets.ts';
import { formatAppPhone } from '@/shared/app/app-phone.ts';
import { PATIENT_STATUS_TONES } from '@/shared/app/app-tones.ts';
import { DataTable, exportTableCsv } from '@/shared/components/DataTable/index.ts';
import type { DataTableBulkAction } from '@/shared/components/DataTableBulkBar/index.ts';
import type { DataTableRowAction } from '@/shared/components/DataTableRowActions/index.ts';
import {
  PatientDeleteConfirm,
  type PatientDeleteTarget,
} from '@/shared/components/PatientDeleteConfirm/index.ts';
import { PatientDrawer } from '@/shared/components/PatientDrawer/index.ts';
import type { ContactCardActions } from '@/shared/components/PersonCard/index.ts';
import { RetryError } from '@/shared/components/RetryError/index.ts';
import { RoomTableEmpty } from '@/shared/components/RoomTableEmpty/index.ts';
import { useRoomFilters } from '@/shared/components/RoomToolbar/index.ts';
import type { LoadFailure } from '@/shared/errors/load-failure.ts';
import { canExportRows, useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppNavigate } from '@/shared/hooks/useAppNavigate/index.ts';
import { useDataTableUrlState } from '@/shared/hooks/useDataTableUrlState/index.ts';
import { usePatientList } from '@/shared/hooks/usePatients/index.ts';
import { usePaymentAccess } from '@/shared/hooks/usePaymentAccess/index.ts';
import { usePrescriptionAccess } from '@/shared/hooks/usePrescriptions/index.ts';
import { useRequireOpenBranch } from '@/shared/hooks/useRequireOpenBranch/index.ts';
import { useRoomList } from '@/shared/hooks/useRoomList/index.ts';
import { useViewportTier } from '@/shared/hooks/useViewportTier/index.ts';
import { FileIcon, PenLine, Pill, Receipt, Trash, Users } from '@/shared/icons/index.ts';
import { notify } from '@/shared/notify/index.ts';

import { PatientsToolbar } from './components/PatientsToolbar/index.ts';
import { usePatientsDialogRoute } from './hooks/usePatientsDialogRoute/index.ts';
import { usePatientsTable } from './hooks/usePatientsTable/index.ts';
import {
  PATIENT_FILTER_FIELDS,
  PATIENTS_KEYS,
  PATIENTS_NS,
  PATIENTS_TABLE_ID,
} from './patients.constants.ts';
import { patientListParamsOf } from './patients.params.ts';
import { PATIENTS_SEARCH_DEFAULTS, validatePatientsSearch } from './patients.search.ts';

/** The exported file's name. */
const EXPORT_FILE_NAME = 'patients.csv';

/**
 * The filter part of the list's params — a change to it (a search, "Apply
 * filter") shows the table's placeholder rows in place of the rows; a view or sort change keeps the
 * rows until the new page arrives (`patients.md:253`).
 */
function filterKeyOf(params: ReturnType<typeof patientListParamsOf>): string {
  return JSON.stringify([
    params.q,
    params.types,
    params.status,
    params.conversion,
    params.created,
    params.followUp,
  ]);
}

/** What the table shows with no rows: why the list could not be read, else the room's empty state. */
function PatientsEmpty({
  failure,
  ...filters
}: {
  failure: LoadFailure | null;
  filtered: boolean;
  onClearFilters: () => void;
}) {
  const { t } = useTranslation(PATIENTS_NS);
  if (failure) return <RetryError {...failure} />;
  return (
    <RoomTableEmpty
      {...filters}
      tone="sage"
      icon={<Users />}
      title={t(PATIENTS_KEYS.empty.title)}
      description={t(PATIENTS_KEYS.empty.description)}
    />
  );
}

/**
 * Patients room (KICKOFF §6.5; `patients.md`): the room toolbar — views,
 * search, Filters, saved views, Columns and "New patient" (a floating pill on
 * a phone) — over the shared table: folded columns on a tablet, rows on a
 * phone, selection and the bulk bar from `md`, row actions (New invoice · Edit · Delete),
 * infinite scroll over cursor pages. The view, search, filters and
 * sort live in the URL; the list read follows them, and a read that fails with
 * nothing to show says why inside the table, with "Try again". Its dialog route —
 * `create/` — renders nothing: this page reads the URL and opens the drawer.
 */
export function PatientsPage() {
  const { t } = useTranslation(PATIENTS_NS);
  const navigate = useAppNavigate();
  const { organizationSlug = '' } = useParams({ strict: false });
  const search = validatePatientsSearch(useSearch({ strict: false }));
  const params = patientListParamsOf(search);
  const { patchSearch } = useDataTableUrlState(true);
  const access = useAppAccess();
  const money = usePaymentAccess();
  const tier = useViewportTier();
  const filters = useRoomFilters(PATIENT_FILTER_FIELDS);
  const [deleting, setDeleting] = useState<PatientDeleteTarget | null>(null);
  const { dialog, close } = usePatientsDialogRoute();

  const list = usePatientList(params);
  const { rows, loading, failure } = useRoomList(
    list,
    PATIENTS_TABLE_ID,
    filterKeyOf(params),
  );

  const go = (navigation: AppCommandNavigation) => void navigate(navigation);
  const can = (action: 'create' | 'edit' | 'delete') =>
    access.isResolved && access.can('patients', action);
  const prescribes = usePrescriptionAccess().writes;
  const openFile = (patient: PatientRow) =>
    go(
      appCommandNavigation('patient', {
        organizationSlug,
        recordId: patient.id,
        // Activity open on tablet and desktop, closed on a phone (H:4687, §6.6).
        search: { activity: tier === 'phone' ? 'closed' : 'open' },
      }),
    );
  const editPatient = (patient: PatientRow) =>
    go(
      // Over the list, which stays as it is behind the form (bug 68).
      appCommandNavigation('patientEdit', {
        organizationSlug,
        recordId: patient.id,
        referrer: 'patients',
      }),
    );
  // A new patient or bill needs an open branch: a manager without one lands on setup (§6.3).
  const requireOpenBranch = useRequireOpenBranch();
  const openCreate = () =>
    requireOpenBranch(
      () =>
        void navigate({ ...organizationPatientCreate(organizationSlug), search: true }),
    );

  const contactActions = (patient: PatientRow): ContactCardActions => ({
    onOpenPatientFile: () => openFile(patient),
    onEditContact: can('edit') ? () => editPatient(patient) : undefined,
    onNewLead:
      access.isResolved && access.can('leads', 'create')
        ? () =>
            go({
              ...appCommandNavigation('newLead', { organizationSlug }),
              search: { name: patientName(patient), phone: patient.phone },
            })
        : undefined,
    onNewAppointment:
      access.isResolved && access.can('appointments', 'create')
        ? () =>
            go(
              appCommandNavigation('newAppointment', {
                organizationSlug,
                referrer: 'patients',
                // The booking is the person's (`who=` a contact id).
                search: { who: patient.contactId },
              }),
            )
        : undefined,
  });

  const table = usePatientsTable({
    rows: loading ? [] : rows,
    sort: search.sort,
    onSortChange: (sort) => patchSearch({ sort }),
    contactActions,
  });

  const rowActions = (patient: PatientRow): DataTableRowAction[] => {
    const actions: DataTableRowAction[] = [];
    // New invoice bills the patient over the list (`payment:create`). Collect waits for a row's
    // dues: a patient row carries none, and one totals read per row is not made (G4, G-P8).
    if (money.canCreate) {
      actions.push({
        id: 'new-invoice',
        label: t(PATIENTS_KEYS.rowActions.newInvoice),
        icon: Receipt,
        onSelect: () =>
          requireOpenBranch(() =>
            go(
              appCommandNavigation('newInvoice', {
                organizationSlug,
                referrer: 'patients',
                search: { type: 'clinic', patient: patient.id },
              }),
            ),
          ),
      });
    }
    // Write prescription opens the patient's New prescription drawer (feat-prescription-composer
    // §6.2) — for a member who passes the file's create gate (View-as aware).
    if (prescribes) {
      actions.push({
        id: 'write-prescription',
        label: t(PATIENTS_KEYS.rowActions.writePrescription),
        icon: Pill,
        onSelect: () =>
          go(
            appCommandNavigation('newPrescription', {
              organizationSlug,
              recordId: patient.id,
            }),
          ),
      });
    }
    if (can('edit')) {
      actions.push({
        id: 'edit',
        label: t(PATIENTS_KEYS.rowActions.edit),
        icon: PenLine,
        onSelect: () => editPatient(patient),
      });
    }
    if (can('delete')) {
      actions.push({
        id: 'delete',
        label: t(PATIENTS_KEYS.rowActions.delete),
        icon: Trash,
        destructive: true,
        onSelect: () => setDeleting({ id: patient.id, name: patientName(patient) }),
      });
    }
    return actions;
  };

  const bulkActions: DataTableBulkAction<PatientRow>[] = canExportRows(
    access,
    'patient:export',
  )
    ? [
        {
          id: 'export',
          label: t(PATIENTS_KEYS.bulk.export),
          icon: FileIcon,
          onSelect: (selected) => {
            exportTableCsv({
              table,
              rows: selected,
              fileName: EXPORT_FILE_NAME,
              cell: (columnId, patient) =>
                columnId === 'name'
                  ? `${patientName(patient)} · ${formatAppPhone(patient.phone)}`
                  : undefined,
            });
            notify.success(t(PATIENTS_KEYS.bulk.exported, { count: selected.length }));
          },
        },
      ]
    : [];

  return (
    <section
      data-testid="patients-page"
      className="bg-canvas flex min-h-0 flex-1 flex-col"
    >
      <PatientsToolbar
        table={table}
        view={search.view ?? PATIENTS_SEARCH_DEFAULTS.view}
        onViewChange={(view: PatientView) =>
          patchSearch({ view: view === PATIENTS_SEARCH_DEFAULTS.view ? undefined : view })
        }
        onNewPatient={can('create') ? openCreate : undefined}
      />
      <DataTable
        table={table}
        tableId={PATIENTS_TABLE_ID}
        label={t(PATIENTS_KEYS.manifest.title)}
        recordsLabel={t(PATIENTS_KEYS.table.records)}
        fold
        selectable
        minWidth={1450}
        onRowClick={(row) => openFile(row.original)}
        getRowTone={(row) => PATIENT_STATUS_TONES[row.original.status]}
        rowActions={(row) => rowActions(row.original)}
        bulkActions={bulkActions}
        hasNextPage={!loading && list.hasNextPage}
        isFetchingNextPage={list.isFetchingNextPage}
        fetchNextPage={list.fetchNextPage}
        loading={loading}
        empty={
          <PatientsEmpty
            failure={failure}
            filtered={filters.count > 0}
            onClearFilters={() => filters.apply({})}
          />
        }
        className="m-(--room-card-margin) flex-1"
      />
      <PatientDeleteConfirm patient={deleting} onClose={() => setDeleting(null)} />
      <PatientDrawer
        mode="create"
        open={dialog.kind === 'create'}
        prefill={dialog.kind === 'create' ? dialog.prefill : undefined}
        onClose={close}
        // The list stays and refetches with the new patient first (D28).
        onCreated={close}
      />
      <Outlet />
    </section>
  );
}
