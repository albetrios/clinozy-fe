import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import { readNow } from '@/core/http/queryClient.ts';
import type { DeleteReason } from '@/shared/api/app/app-schema.ts';
import { fetchMedicine } from '@/shared/api/app/medicines-api.ts';
import {
  approvePrescription,
  createPrescription,
  deletePrescription,
  fetchRxSheetClinic,
  listPatientPrescriptions,
  listPrescriptionKits,
  listRxMedicines,
  prescriptionQueryKeys,
  restorePrescription,
  updatePrescription,
} from '@/shared/api/app/prescriptions-api.ts';
import {
  type PrescriptionFields,
  type PrescriptionRecord,
  type RxCatalog,
  type RxCatalogMedicine,
  rxCatalogOf,
  type RxStoreMedicine,
} from '@/shared/api/app/prescriptions-contracts.ts';
import { todayQueryKeys } from '@/shared/api/app/today-api.ts';
import { isListCutShort } from '@/shared/api/fetch-all-pages.ts';
import { passesPatientFileGate } from '@/shared/app/patient-file-sections.ts';
import { afterPartlySaved, isHttpError } from '@/shared/errors/HttpError.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppMutation } from '@/shared/hooks/useAppMutation/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import type { CrudMutationOptions } from '@/shared/hooks/useCreate/index.ts';
import { isReadRefused, useKeptRecord } from '@/shared/hooks/useKeptRecord/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

/** How long the kits, the store's medicines and the sheet's clinic are reused. */
const CATALOG_STALE_MS = 5 * 60_000;

// ── Access ──

/** What the member may do with a patient's prescriptions. */
export interface PrescriptionAccess {
  /** The member's codes have answered — an unresolved `false` means "not known yet". */
  resolved: boolean;
  /** Write a new one (`patient_prescription:create`): Save prescription, Copy, the kits. */
  writes: boolean;
  /** Change a draft and approve it (`patient_prescription:update`): "Save & approve" (Q19). */
  approves: boolean;
  /** Delete a draft (`patient_prescription:delete`). */
  deletes: boolean;
  /** The store's medicines as suggestions (`medicine:read`). */
  readsMedicines: boolean;
}

/**
 * The member's prescription access, from the codes in force (a View-as preview's too).
 */
export function usePrescriptionAccess(): PrescriptionAccess {
  const access = useAppAccess();
  return useMemo(() => {
    const resolved = access.isResolved;
    const writes = resolved && passesPatientFileGate(access, 'prescriptions');
    const holds = (code: string) => resolved && access.canCode(code);
    return {
      resolved,
      writes,
      approves: holds('patient_prescription:update'),
      deletes: holds('patient_prescription:delete'),
      readsMedicines: holds('medicine:read'),
    };
  }, [access]);
}

// ── Reads ──

/** Options of {@link usePatientPrescriptions}. */
export interface PatientPrescriptionsOptions {
  /** Read only for a member who may see them (`patient_prescription:read`). */
  enabled?: boolean;
  /** Toast a failed read (default true); off where the screen shows the failure in place. */
  notifyOnError?: boolean;
}

/**
 * One patient's prescriptions, newest first (`GET …/prescriptions`, every page) — the section,
 * the Overview's card, Activity and the drawer's "Repeat last Rx"; idle without a patient.
 */
export function usePatientPrescriptions(
  patientId: string,
  { enabled = true, notifyOnError = true }: PatientPrescriptionsOptions = {},
) {
  const organizationId = useOrganizationId();
  return useAppQuery({
    queryKey: prescriptionQueryKeys.list(organizationId, patientId),
    queryFn: () => listPatientPrescriptions(patientId),
    enabled: enabled && patientId !== '' && organizationId !== null,
    notifyOnError,
  });
}

/** The member's own kits (`GET /app/prescription-kits`) — the drawer's Quick fill. */
export function usePrescriptionKits({ enabled = true }: { enabled?: boolean } = {}) {
  const organizationId = useOrganizationId();
  return useAppQuery({
    queryKey: prescriptionQueryKeys.kits(organizationId),
    queryFn: listPrescriptionKits,
    enabled: enabled && organizationId !== null,
    staleTime: CATALOG_STALE_MS,
  });
}

/**
 * The store's medicines as read: `isWhole` false when the read stopped at the page cap
 * ({@link isListCutShort}) — a medicine missing from it may still be in the store.
 */
interface RxStoreRead {
  medicines: RxStoreMedicine[];
  isWhole: boolean;
}

/** The store's medicines — one key and fetch for the drawer and a check that waits. */
const rxMedicinesQuery = (organizationId: string | null) => ({
  queryKey: prescriptionQueryKeys.medicines(organizationId),
  queryFn: async (): Promise<RxStoreRead> => {
    const medicines = await listRxMedicines();
    return { medicines, isWhole: !isListCutShort(medicines) };
  },
  staleTime: CATALOG_STALE_MS,
});

/** The store's medicines with their compositions, and whether the read holds them all. */
export interface RxStoreLoad {
  medicines: RxCatalogMedicine[];
  /** False when the store had more medicines than one read brings: a missing one proves nothing. */
  isWhole: boolean;
}

/**
 * Read the store now, with its compositions: the copy {@link useRxCatalog} keeps while it is
 * fresh, else the server's. None without `medicine:read`; a failed read rejects.
 */
export function useLoadRxStore() {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const { readsMedicines } = usePrescriptionAccess();
  return async (): Promise<RxStoreLoad> => {
    if (!readsMedicines) return { medicines: [], isWhole: true };
    const store = await readNow(queryClient, rxMedicinesQuery(organizationId));
    return {
      medicines: rxCatalogOf(store.medicines, []).medicines,
      isWhole: store.isWhole,
    };
  };
}

/** {@link useLoadRxStore}'s medicines alone — an allergy check matches the ones it has. */
export function useLoadRxMedicines() {
  const loadStore = useLoadRxStore();
  return async () => (await loadStore()).medicines;
}

/**
 * Whether the store's read as the drawer holds it has every medicine (bug 97): false once a read
 * stopped at the page cap. Reads nothing itself; true until the store has been read.
 */
export function useRxStoreIsWhole(): boolean {
  const organizationId = useOrganizationId();
  const { data } = useAppQuery({
    ...rxMedicinesQuery(organizationId),
    enabled: false,
    notifyOnError: false,
    select: (store) => store.isWhole,
  });
  return data ?? true;
}

/**
 * Which of these store medicines the server says are gone (bug 97): each asked on its own, now
 * (`GET /app/medicines/{id}`), and counted gone only on a 404 — a live one, a failed read or no
 * answer keeps its line linked. Never a cached list: a medicine added since it was read is live.
 * Nothing is asked without `medicine:read`.
 *
 * The 404 cannot tell a medicine this clinic deleted from an id that is not this clinic's — the
 * server's read answers both alike, and no read of deleted medicines exists — and it need not: the
 * ids asked about come from this clinic's own prescriptions, kits and drafts, which the server only
 * ever saved with its own medicines, so a 404 here is one it deleted. Unlinking only drops an id (the
 * line keeps its name as outside), never links one, and the server's save still refuses any other
 * clinic's id it is sent.
 */
export function useFindRemovedRxMedicines() {
  const { readsMedicines } = usePrescriptionAccess();
  return useCallback(
    async (ids: readonly string[]): Promise<ReadonlySet<string>> => {
      if (!readsMedicines || ids.length === 0) return new Set();
      const answers = await Promise.all(
        ids.map(async (id) => {
          try {
            await fetchMedicine(id);
            return [];
          } catch (error) {
            return isHttpError(error) && error.status === 404 ? [id] : [];
          }
        }),
      );
      return new Set(answers.flat());
    },
    [readsMedicines],
  );
}

/** A read that failed, or was not asked for, brings nothing. */
const NONE: readonly never[] = [];

/** The Rx drawer's medicines while they are being read. */
export interface RxCatalogRead {
  /**
   * Undefined until the patient's prescriptions (and the store, when read) have answered once;
   * the last copy stays while they are read again.
   */
  data: RxCatalog | undefined;
  /** The store could not be read: no composition is known, only the names. */
  isStoreUnread: boolean;
}

/**
 * The Rx drawer's medicines (H:4806): the store's (`GET /app/medicines`, for a member holding
 * `medicine:read`) and every name the patient's prescriptions carry, each with the patient's
 * last line of it (`rxCatalogOf`). Idle without a patient. A failed store read leaves the
 * patient's own names.
 */
export function useRxCatalog(patientId: string): RxCatalogRead {
  const organizationId = useOrganizationId();
  const { readsMedicines } = usePrescriptionAccess();
  const reads = readsMedicines && patientId !== '';
  const prescriptions = usePatientPrescriptions(patientId);
  const store = useAppQuery({
    ...rxMedicinesQuery(organizationId),
    enabled: reads && organizationId !== null,
  });
  // After a changed role both are read again from nothing, on a dead connection for ever: the last
  // copy stands meanwhile. The store's goes with the right to read it.
  const keptPrescriptions = useKeptRecord(
    patientId,
    prescriptions.data,
    isReadRefused(prescriptions.error),
  );
  const storeData = reads ? store.data?.medicines : undefined;
  const keptStore = useKeptRecord(
    (reads && organizationId) || undefined,
    storeData,
    isReadRefused(store.error),
  );
  const lines = prescriptions.isPending
    ? keptPrescriptions
    : (prescriptions.data ?? NONE);
  // Settled, not succeeded: a failed read never keeps the doctor from writing a name as typed.
  const medicines = reads && store.isPending ? keptStore : (storeData ?? NONE);
  const data = useMemo(
    () => (medicines && lines ? rxCatalogOf(medicines, lines) : undefined),
    [medicines, lines],
  );
  return { data, isStoreUnread: reads && store.isError && store.data === undefined };
}

/** The printed sheet's clinic read — one key and fetch for the hook and a print that waits. */
function rxSheetClinicQuery(organizationId: string | null, branchId: string | null) {
  return {
    queryKey: prescriptionQueryKeys.sheetClinic(organizationId, branchId),
    queryFn: () => fetchRxSheetClinic({ branchId }),
    staleTime: CATALOG_STALE_MS,
  };
}

/** The printed sheet's clinic — its name and specialties — and the branch's phone and GSTIN. */
export function useRxSheetClinic(branchId: string | null, { notifyOnError = true } = {}) {
  const organizationId = useOrganizationId();
  const { resolved } = usePrescriptionAccess();
  return useAppQuery({
    ...rxSheetClinicQuery(organizationId, branchId),
    notifyOnError,
    enabled: resolved && organizationId !== null,
  });
}

/**
 * Read a printed sheet's clinic now: the copy {@link useRxSheetClinic} keeps, else the
 * server's — so a print waits for it instead of skipping. A failed read toasts with Retry, as
 * the hook's does, and rejects.
 */
export function useLoadRxSheetClinic() {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  return (branchId: string | null) =>
    // `query({ staleTime: 'static' })`, not the deprecated `ensureQueryData`: the copy
    // the hook keeps is served as it is, and the network is touched only on a miss.
    readNow(queryClient, {
      ...rxSheetClinicQuery(organizationId, branchId),
      staleTime: 'static',
      meta: { notifyOnError: true },
    });
}

// ── Writes ──

/**
 * What a prescription write refreshes: every patient's list and every prescription's read,
 * Today's floor — its pharmacy card joins the approved prescription of each booking (D149) — and
 * the person's activity.
 */
const rxWriteKeys = (organizationId: string | null) => [
  prescriptionQueryKeys.lists(organizationId),
  prescriptionQueryKeys.details(organizationId),
  todayQueryKeys.floors(),
  // The person's activity: the server writes a `system` entry for a new Rx (`messageQueryKeys`,
  // named here so the hook does not load the messages module).
  ['app', 'messages'],
];

/**
 * Approve what was just written, when asked — "Save & approve" (Q19) — on its own key (the
 * write's key with `:approve`), so a retry replays the write and approves again. A failed
 * approval refreshes the lists first: the draft stands.
 */
function useApproveAfterWrite() {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  return async (
    written: PrescriptionRecord,
    { approve, idempotencyKey }: { approve: boolean; idempotencyKey: string },
  ): Promise<PrescriptionRecord> => {
    if (!approve) return written;
    try {
      return await approvePrescription({
        patientId: written.patientId,
        prescriptionId: written.id,
        idempotencyKey: `${idempotencyKey}:approve`,
      });
    } catch (error) {
      void queryClient.invalidateQueries({
        queryKey: prescriptionQueryKeys.lists(organizationId),
      });
      throw afterPartlySaved(error);
    }
  };
}

/** What a new prescription sends. */
export interface PrescriptionCreateVars {
  patientId: string;
  fields: PrescriptionFields;
  /** The booking of the visit it is written at (the visit flow); none from the section. */
  appointmentId?: string | null;
  /** Approve it once written — a member holding `patient_prescription:update` (Q19). */
  approve?: boolean;
}

/** Write a prescription — a draft, or approved with `approve`; the screen raises its own toast. */
export function useCreatePrescription(
  options: CrudMutationOptions<PrescriptionRecord, PrescriptionCreateVars> = {},
) {
  const organizationId = useOrganizationId();
  const approveAfter = useApproveAfterWrite();
  return useAppMutation<PrescriptionRecord, PrescriptionCreateVars>({
    mutationFn: async ({ patientId, fields, appointmentId, approve = false }, action) => {
      const created = await createPrescription({
        patientId,
        fields,
        appointmentId,
        idempotencyKey: action.idempotencyKey,
      });
      return approveAfter(created, { approve, idempotencyKey: action.idempotencyKey });
    },
    invalidateKeys: rxWriteKeys(organizationId),
    ...options,
  });
}

/** A draft's save: the read it changes (its `updated_at` refuses a stale save) and its fields. */
export interface PrescriptionUpdateVars {
  prescription: PrescriptionRecord;
  fields: PrescriptionFields;
  /** Approve it once saved (Q19). */
  approve?: boolean;
}

/** Save a draft's changes, and approve it with `approve`; the drawer raises its own toast. */
export function useUpdatePrescription(
  options: CrudMutationOptions<PrescriptionRecord, PrescriptionUpdateVars> = {},
) {
  const organizationId = useOrganizationId();
  const approveAfter = useApproveAfterWrite();
  return useAppMutation<PrescriptionRecord, PrescriptionUpdateVars>({
    mutationFn: async ({ prescription, fields, approve = false }, action) => {
      const saved = await updatePrescription({
        patientId: prescription.patientId,
        prescriptionId: prescription.id,
        fields,
        expectedUpdatedAt: prescription.updatedAt,
        idempotencyKey: action.idempotencyKey,
      });
      return approveAfter(saved, { approve, idempotencyKey: action.idempotencyKey });
    },
    invalidateKeys: rxWriteKeys(organizationId),
    ...options,
  });
}

/** The prescription a delete or a restore names. */
export type PrescriptionRef = Pick<PrescriptionRecord, 'id' | 'patientId'>;

/** A draft's delete: the record and the confirm's reason and note. */
export interface PrescriptionDeleteVars {
  prescription: PrescriptionRef;
  reason: DeleteReason;
  note: string | null;
}

/**
 * Delete a draft. The lists and Today refresh — not the prescription's own read, which would
 * answer 404 while its drawer closes. No toast of its own: the reason confirm's
 * "Prescription deleted" with Undo runs {@link useRestorePrescription}.
 */
export function useDeletePrescription(
  options: CrudMutationOptions<void, PrescriptionDeleteVars> = {},
) {
  const organizationId = useOrganizationId();
  return useAppMutation<void, PrescriptionDeleteVars>({
    mutationFn: ({ prescription, reason, note }) =>
      deletePrescription({
        patientId: prescription.patientId,
        prescriptionId: prescription.id,
        reason,
        note,
      }),
    invalidateKeys: [
      prescriptionQueryKeys.lists(organizationId),
      todayQueryKeys.floors(),
    ],
    ...options,
  });
}

/** Put a deleted draft back — the Undo of its toast; silent on success. */
export function useRestorePrescription(
  options: CrudMutationOptions<PrescriptionRecord, PrescriptionRef> = {},
) {
  const organizationId = useOrganizationId();
  return useAppMutation<PrescriptionRecord, PrescriptionRef>({
    mutationFn: (prescription, action) =>
      restorePrescription({
        patientId: prescription.patientId,
        prescriptionId: prescription.id,
        idempotencyKey: action.idempotencyKey,
      }),
    invalidateKeys: rxWriteKeys(organizationId),
    ...options,
  });
}
