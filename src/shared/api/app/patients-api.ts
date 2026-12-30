import { z } from 'zod';

import { api } from '@/core/http/api.ts';
import { pageOf } from '@/core/http/pagination.ts';

import { createdRangeOf, followUpRangeOf } from './app-filter-ranges.ts';
import { ageBandQueryOf } from './app-list-filters.ts';
import type { DeleteReason } from './app-schema.ts';
import { appToday } from './app-time.ts';
import { fetchContact, fetchContactsByIds } from './contacts-api.ts';
import { allergyChangeOf, type PatientAllergies } from './patient-allergies.ts';
import {
  holdsSentChange,
  type KnownPerson,
  knownPersonChange,
  type SentPersonChange,
} from './patient-person.ts';
import {
  editChangeOf,
  patientCreateBodyOf,
  type PatientFields,
  type PatientListParams,
  type PatientPersonInput,
  type PatientRecord,
  type PatientRow,
  patientRowWire,
  patientWire,
  toPatientRecord,
  toPatientRow,
} from './patients-contracts.ts';

/*
 * The Patients domain on clinozy-be (`/app/patients`, api-integration §5.4): the list with its
 * views, filters and sorts, each page joined with its people (`GET /app/contacts?ids=`); one
 * patient with their person; create (on a known person, or with a new one); an edit that writes
 * the person and the file, each carrying its read's `updated_at`; delete with its reason and
 * restore. Every write carries the action's key.
 */

/** TanStack Query keys for the patients, each carrying the organization. */
export const patientQueryKeys = {
  all: ['app', 'patients'] as const,
  /** Every list variant — a write invalidates them all. */
  lists: (organizationId: string | null) =>
    [...patientQueryKeys.all, organizationId, 'list'] as const,
  list: (organizationId: string | null, params: PatientListParams) =>
    [...patientQueryKeys.lists(organizationId), params] as const,
  detail: (organizationId: string | null, patientId: string) =>
    [...patientQueryKeys.all, organizationId, 'detail', patientId] as const,
  /** The drawer's duplicate-number checks — a write on a file refreshes them all. */
  byPhones: (organizationId: string | null) =>
    [...patientQueryKeys.all, organizationId, 'phone'] as const,
  byPhone: (organizationId: string | null, phone: string) =>
    [...patientQueryKeys.byPhones(organizationId), phone] as const,
};

/** One page of the list — the design's 50. */
const PAGE_SIZE = 50;

/** The list's sort keys as the API names them. */
const SORTS = { seq: 'patient_number', followUp: 'follow_up_at' } as const;

/** The list read's query for the URL's params, on the clinic's `today`. */
export function patientListQuery(params: PatientListParams, today: string = appToday()) {
  const created = params.created ? createdRangeOf(params.created, today) : {};
  const followUp = params.followUp ? (followUpRangeOf(params.followUp, today) ?? {}) : {};
  // Follow-up due: anything up to the end of today, the overdue ones included.
  const due = params.view === 'follow' ? followUpRangeOf('today', today)?.to : undefined;
  const status = params.view === 'recall' ? 'inactive' : params.status;
  return {
    limit: PAGE_SIZE,
    q: params.q === '' ? undefined : params.q,
    types: params.types?.length ? params.types.join(',') : undefined,
    status,
    conversion: params.conversion,
    ...ageBandQueryOf(params.age),
    created_from: created.from,
    created_to: created.to,
    follow_up_at_from: followUp.from,
    follow_up_at_to: due ?? followUp.to,
    sort: params.sort ? SORTS[params.sort] : undefined,
    order: params.sort ? params.order : undefined,
  };
}

/** One page of patients for the URL's params, each with their person; `after` is the cursor. */
export async function listPatients(
  params: PatientListParams,
  after?: string,
): Promise<{ rows: PatientRow[]; next: string | null; total: number | null }> {
  const response = await api.get('/app/patients', {
    query: { ...patientListQuery(params), after },
  });
  const rows = z.array(patientRowWire).parse(response.data ?? []);
  const people = await fetchContactsByIds(rows.map((row) => row.contact_id));
  const pagination = response.meta?.pagination;
  return {
    rows: rows.map((row) => toPatientRow(row, people.get(row.contact_id) ?? null)),
    ...pageOf(pagination),
  };
}

/** One patient with their person — a 404 when gone or in a branch the member cannot see. */
export async function fetchPatient(patientId: string): Promise<PatientRecord> {
  const response = await api.get('/app/patients/{patient_id}', {
    params: { patient_id: patientId },
  });
  const patient = patientWire.parse(response.data);
  return toPatientRecord(patient, await fetchContact(patient.contact_id));
}

/** A patient's allergies as the server holds them now, and the file's `updated_at` they go with. */
export type PatientAllergiesRead = Pick<
  PatientRecord,
  'allergies' | 'hasNoKnownAllergies' | 'updatedAt'
>;

/** A patient's allergies alone, in one request — what a prescription's save checks last (PF24). */
export async function fetchPatientAllergies(
  patientId: string,
): Promise<PatientAllergiesRead> {
  const response = await api.get('/app/patients/{patient_id}', {
    params: { patient_id: patientId },
  });
  const patient = patientWire.parse(response.data);
  return {
    allergies: patient.allergies,
    hasNoKnownAllergies: patient.has_no_known_allergies ?? null,
    updatedAt: patient.updated_at,
  };
}

/**
 * What the desk typed about someone the clinic already knows, on their contact — before their file
 * is made, so a cut in between leaves nothing half done: the next try finds its own change there
 * and goes on. `409 record_changed` when a colleague changed them since the drawer read them.
 */
async function writeKnownPerson({
  known,
  fields,
  sent,
  idempotencyKey,
}: {
  known: KnownPerson;
  fields: PatientFields;
  sent: SentPersonChange[];
  idempotencyKey: string;
}): Promise<void> {
  const contact = await fetchContact(known.seen.id);
  const change = knownPersonChange(known, contact, fields);
  if (!change) return;
  const expected = holdsSentChange(known, contact, sent)
    ? contact.updatedAt
    : known.seen.updatedAt;
  sent.push({ person: known, fields });
  await api.patch('/app/contacts/{contact_id}', {
    params: { contact_id: contact.id },
    body: { ...change, expected_updated_at: expected },
    // What is sent can shrink between tries (a half that landed): another body, another key.
    idempotencyKey: [idempotencyKey, 'contact', expected, fieldCodes(change)].join(':'),
  });
}

/** A change's fields, short — an idempotency key takes 255 characters. */
const fieldCodes = (change: object) =>
  Object.keys(change)
    .map((field) => field.replaceAll('_', '').slice(0, 10))
    .join('.');

/**
 * A new patient — on a person the clinic knows (`contact_id`) or with a new one. `409
 * contact_is_patient` when the person already has a file, `409 contact_phone_exists` when a new
 * person's number is someone else's.
 */
export async function createPatient({
  fields,
  person,
  sent = [],
  idempotencyKey,
}: {
  fields: PatientFields;
  person: PatientPersonInput;
  /** The changes to the known person this save has sent so far, its failed tries too; added to. */
  sent?: SentPersonChange[];
  idempotencyKey: string;
}): Promise<PatientRecord> {
  if (person !== 'new' && 'contactId' in person && person.known) {
    await writeKnownPerson({ known: person.known, fields, sent, idempotencyKey });
  }
  const response = await api.post('/app/patients', {
    body: patientCreateBodyOf(fields, person),
    idempotencyKey,
  });
  const patient = patientWire.parse(response.data);
  return toPatientRecord(patient, await fetchContact(patient.contact_id));
}

/**
 * An edit: the person's change (`PATCH /app/contacts/:contact_id`), then the file's (`PATCH
 * /app/patients/:patient_id`) — each only when something of it changed, each with its read's
 * `updated_at` (`409 record_changed` when it changed since) and its own key from the action's.
 * After a try that failed, the patient is read again first: a half that try did save is not sent
 * twice, nor taken for a colleague's (`editChangeOf`).
 */
export async function updatePatient({
  record,
  fields,
  sent = [],
  idempotencyKey,
}: {
  record: PatientRecord;
  fields: PatientFields;
  /** The fields this save has sent so far, its failed tries too; added to. */
  sent?: PatientFields[];
  idempotencyKey: string;
}): Promise<PatientRecord> {
  const current = sent.length > 0 ? await fetchPatient(record.id) : record;
  const { person, file } = editChangeOf({ record, current, sent, fields });
  sent.push(fields);
  if (person) {
    await api.patch('/app/contacts/{contact_id}', {
      params: { contact_id: record.contactId },
      body: { ...person.change, expected_updated_at: person.expected },
      idempotencyKey: `${idempotencyKey}:contact:${person.expected}`,
    });
  }
  if (file) {
    await api.patch('/app/patients/{patient_id}', {
      params: { patient_id: record.id },
      body: { ...file.change, expected_updated_at: file.expected },
      idempotencyKey: `${idempotencyKey}:patient:${file.expected}`,
    });
  }
  return fetchPatient(record.id);
}

/**
 * A patient's allergies alone (the Rx check panel), over the file as read: `409 record_changed` when
 * a colleague saved it since. After a try that failed, the patient is read again first: allergies
 * that try did save are not sent twice, nor taken for a colleague's.
 */
export async function updatePatientAllergies({
  record,
  allergies,
  sent = [],
  idempotencyKey,
}: {
  record: PatientRecord;
  allergies: PatientAllergies;
  /** What this save has sent so far, its failed tries too; added to. */
  sent?: PatientAllergies[];
  idempotencyKey: string;
}): Promise<PatientRecord> {
  const current = sent.length > 0 ? await fetchPatient(record.id) : record;
  const isOwn =
    current.updatedAt !== record.updatedAt &&
    sent.some(
      (earlier) =>
        allergyChangeOf(record, earlier) !== null &&
        allergyChangeOf(current, earlier) === null,
    );
  const from = isOwn ? current : record;
  const change = allergyChangeOf(from, allergies);
  sent.push(allergies);
  if (change) {
    await api.patch('/app/patients/{patient_id}', {
      params: { patient_id: record.id },
      body: { ...change, expected_updated_at: from.updatedAt },
      idempotencyKey: `${idempotencyKey}:allergies:${from.updatedAt}`,
    });
  }
  return fetchPatient(record.id);
}

/** Delete a patient with the reason the member picked (restorable for the clinic's purge window). */
export async function deletePatient({
  patientId,
  reason,
  note,
}: {
  patientId: string;
  reason: DeleteReason;
  note: string | null;
}): Promise<void> {
  await api.delete('/app/patients/{patient_id}', {
    params: { patient_id: patientId },
    reason,
    note: note ?? undefined,
  });
}

/** Bring a deleted patient back. */
export async function restorePatient(
  patientId: string,
  idempotencyKey: string,
): Promise<PatientRecord> {
  const response = await api.post('/app/patients/{patient_id}/restore', {
    params: { patient_id: patientId },
    idempotencyKey,
  });
  const patient = patientWire.parse(response.data);
  return toPatientRecord(patient, await fetchContact(patient.contact_id));
}
