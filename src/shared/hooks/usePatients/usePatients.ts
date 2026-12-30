import { useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';

import type { DeleteReason } from '@/shared/api/app/app-schema.ts';
import { appointmentQueryKeys } from '@/shared/api/app/appointments-api.ts';
import { commandSearchQueryKeys } from '@/shared/api/app/command-search-api.ts';
import { contactQueryKeys, findContactsByPhone } from '@/shared/api/app/contacts-api.ts';
import { leadQueryKeys } from '@/shared/api/app/leads-api.ts';
import { MEDICAL_ROOM_QUERY_KEY } from '@/shared/api/app/medicines-api.ts';
import type { PatientAllergies } from '@/shared/api/app/patient-allergies.ts';
import type { SentPersonChange } from '@/shared/api/app/patient-person.ts';
import {
  createPatient,
  deletePatient,
  fetchPatient,
  listPatients,
  patientQueryKeys,
  restorePatient,
  updatePatient,
  updatePatientAllergies,
} from '@/shared/api/app/patients-api.ts';
import type {
  PatientFields,
  PatientListParams,
  PatientPersonInput,
  PatientRecord,
  PatientRow,
} from '@/shared/api/app/patients-contracts.ts';
import { useAppMutation } from '@/shared/hooks/useAppMutation/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import type { CrudMutationOptions } from '@/shared/hooks/useCreate/index.ts';
import { useCursorList } from '@/shared/hooks/useCursorList/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

/**
 * What shows a patient's file beside their own reads: the people (a name or a number is the
 * contact's, and which file they have), their leads (a new file converts the lead), their
 * bookings, the medicine store (its prescriptions to fill) and ⌘K's results.
 */
const PATIENT_BESIDE_KEYS = [
  contactQueryKeys.all,
  leadQueryKeys.all,
  appointmentQueryKeys.all,
  MEDICAL_ROOM_QUERY_KEY,
  commandSearchQueryKeys.all,
];

/** What a patient write refreshes: every patient read, and what shows their file beside it. */
const PATIENT_WRITE_KEYS = [patientQueryKeys.all, ...PATIENT_BESIDE_KEYS];

// ── Reads ──

/**
 * The Patients list, 50 rows a page (`GET /app/patients`, each page joined with its people) —
 * the room's infinite scroll, for the URL's params; while new ones load the previous rows stay
 * on screen (`isRefreshing`). A failed read raises no toast here: the room keeps the last copy
 * and offers Retry.
 */
export function usePatientList(params: PatientListParams) {
  const organizationId = useOrganizationId();
  return useCursorList<PatientRow>({
    queryKey: patientQueryKeys.list(organizationId, params),
    queryFn: async (after) => {
      const page = await listPatients(params, after);
      return { rows: page.rows, next: page.next, hasMore: page.next !== null };
    },
    notifyOnError: false,
    enabled: organizationId !== null,
  });
}

/** One patient with their person; idle while there is no id. A deleted or unknown id is a 404. */
export function usePatient(id: string | undefined) {
  const organizationId = useOrganizationId();
  return useAppQuery({
    queryKey: patientQueryKeys.detail(organizationId, id ?? ''),
    queryFn: () => fetchPatient(id ?? ''),
    enabled: Boolean(id) && organizationId !== null,
  });
}

/**
 * The people already on a number (E.164) — the drawer asks once the Mobile field has ten
 * digits; idle while `phone` is null. Their `patientId` says whether they have a file. A failed
 * lookup shows no notice, so it raises no toast either.
 */
export function usePeopleByPhone(phone: string | null) {
  const organizationId = useOrganizationId();
  return useAppQuery({
    queryKey: patientQueryKeys.byPhone(organizationId, phone ?? ''),
    queryFn: () => findContactsByPhone(phone ?? ''),
    enabled: phone !== null && organizationId !== null,
    notifyOnError: false,
  });
}

// ── Writes ──

/**
 * What one save has sent so far, kept across its failed tries: the next try tells its own half
 * from a colleague's by it. `key` names what the save started from; another key starts empty, and
 * so does the save after one that went through.
 */
function useSentSoFar<T>() {
  const log = useRef<{ key: string; sent: T[] }>({ key: '', sent: [] });
  return async <TData>(
    key: string,
    write: (sent: T[]) => Promise<TData>,
  ): Promise<TData> => {
    if (log.current.key !== key) log.current = { key, sent: [] };
    const saved = await write(log.current.sent);
    log.current = { key: '', sent: [] };
    return saved;
  };
}

/** What a create sends: the drawer's fields and who the patient is. */
export interface PatientCreateVars {
  fields: PatientFields;
  person: PatientPersonInput;
}

/**
 * Create a patient — not optimistic (the drawer shows "Saving…"); the list refetches with the
 * new patient first (D28). No toast of its own: the full drawer says "Patient #3509 created"
 * with "Open file". On someone the clinic knows, what was typed about them is saved on their
 * contact first.
 */
export function useCreatePatient(
  options: CrudMutationOptions<PatientRecord, PatientCreateVars> = {},
) {
  const withSent = useSentSoFar<SentPersonChange>();
  return useAppMutation<PatientRecord, PatientCreateVars>({
    mutationFn: (vars, action) => {
      const { person } = vars;
      const seen =
        person !== 'new' && 'contactId' in person ? person.known?.seen : undefined;
      return withSent(`${seen?.id}|${seen?.updatedAt}`, (sent) =>
        createPatient({ ...vars, ...action, sent }),
      );
    },
    invalidateKeys: PATIENT_WRITE_KEYS,
    ...options,
  });
}

/** Run a write whose failure refreshes every patient read too: a part of it may be in. */
function useRefreshOnFailure() {
  const queryClient = useQueryClient();
  return async <TData>(write: () => Promise<TData>): Promise<TData> => {
    try {
      return await write();
    } catch (error) {
      for (const queryKey of PATIENT_WRITE_KEYS) {
        void queryClient.invalidateQueries({ queryKey });
      }
      throw error;
    }
  };
}

/** What a patient save sends: the record as read and the drawer's fields. */
export interface PatientUpdateVars {
  record: PatientRecord;
  fields: PatientFields;
}

/**
 * Save a patient — not optimistic; the person's change and the file's, each refused when
 * someone saved it meanwhile (`409 record_changed`), our own half of a cut save excepted. The
 * drawer names the patient in its toast ("Priya Shah saved"). A failed save refreshes the reads
 * too: one of its halves may be in.
 */
export function useUpdatePatient(
  options: CrudMutationOptions<PatientRecord, PatientUpdateVars> = {},
) {
  const refreshing = useRefreshOnFailure();
  const withSent = useSentSoFar<PatientFields>();
  return useAppMutation<PatientRecord, PatientUpdateVars>({
    mutationFn: (vars, action) => {
      const { id, updatedAt, contactUpdatedAt } = vars.record;
      return refreshing(() =>
        withSent(`${id}|${updatedAt}|${contactUpdatedAt}`, (sent) =>
          updatePatient({ ...vars, ...action, sent }),
        ),
      );
    },
    invalidateKeys: PATIENT_WRITE_KEYS,
    ...options,
  });
}

/** What an allergies save sends: the record as read, and the allergies as they should be. */
export interface PatientAllergiesVars {
  record: PatientRecord;
  allergies: PatientAllergies;
}

/**
 * Save a patient's allergies alone — the Rx check panel's add and remove. Not optimistic: a warning
 * must not come or go before the server holds it. Refused when someone saved the file meanwhile
 * (`409 record_changed`), our own cut save excepted; a failed save refreshes the reads too.
 */
export function useUpdatePatientAllergies(
  options: CrudMutationOptions<PatientRecord, PatientAllergiesVars> = {},
) {
  const refreshing = useRefreshOnFailure();
  const withSent = useSentSoFar<PatientAllergies>();
  return useAppMutation<PatientRecord, PatientAllergiesVars>({
    mutationFn: (vars, action) =>
      refreshing(() =>
        withSent(`${vars.record.id}|${vars.record.updatedAt}`, (sent) =>
          updatePatientAllergies({ ...vars, ...action, sent }),
        ),
      ),
    invalidateKeys: PATIENT_WRITE_KEYS,
    ...options,
  });
}

/** What a confirmed patient delete sends: the record and the Reason confirm's choice. */
export interface PatientDeleteVars {
  id: string;
  reason: DeleteReason;
  note: string | null;
}

/**
 * Remove a patient — optimistic: the row leaves every cached list page at once and comes back
 * if the write fails. The lists, the number checks and what shows the file elsewhere refresh —
 * not the patient's own read, which would answer 404
 * while their file closes. No toast of its own: the Reason confirm's "removed" with Undo runs
 * {@link useRestorePatient}.
 */
export function useDeletePatient(
  options: CrudMutationOptions<void, PatientDeleteVars> = {},
) {
  const organizationId = useOrganizationId();
  return useAppMutation<void, PatientDeleteVars, unknown, PatientRow>({
    mutationFn: ({ id, reason, note }) => deletePatient({ patientId: id, reason, note }),
    invalidateKeys: [
      patientQueryKeys.lists(organizationId),
      patientQueryKeys.byPhones(organizationId),
      ...PATIENT_BESIDE_KEYS,
    ],
    optimisticInfinite: {
      queryKey: patientQueryKeys.lists(organizationId),
      update: (rows, { id }) => rows.filter((patient) => patient.id !== id),
    },
    ...options,
  });
}

/** Put a removed patient back — the Undo of its "removed" toast; silent on success. */
export function useRestorePatient(
  options: CrudMutationOptions<PatientRecord, string> = {},
) {
  return useAppMutation<PatientRecord, string>({
    mutationFn: (id, action) => restorePatient(id, action.idempotencyKey),
    invalidateKeys: PATIENT_WRITE_KEYS,
    ...options,
  });
}
