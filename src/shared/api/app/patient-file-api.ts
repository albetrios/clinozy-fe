import { z } from 'zod';

import { api, type ApiData } from '@/core/http/api.ts';
import { wireSchema } from '@/core/http/wire-schema.ts';

import { CHECKIN_FEEL_VALUES, REVIEW_SOURCE_VALUES } from './app-schema.ts';
import { fetchContact } from './contacts-api.ts';
import {
  PATIENT_LANGUAGE_TAGS,
  type PatientFile,
  type PatientFileFeedback,
  type PatientLanguage,
  type PatientNextVisit,
} from './patient-file-contracts.ts';
import { patientQueryKeys } from './patients-api.ts';
import { patientWire, toPatientRecord } from './patients-contracts.ts';

/*
 * The patient file's read on clinozy-be (api-integration §5.4): the patient
 * (`GET /app/patients/:patient_id`), then — at once — their person with every number
 * (`GET /app/contacts/:contact_id`), the person's next booking from its preview
 * (`…/preview`, which answers without the numbers — M46) and the newest check-in and review,
 * whose totals the rail counts.
 */

/**
 * TanStack Query keys for the file's read — under the patients' key, so every patient write
 * (the Edit drawer, a record saved from the file) refreshes it.
 */
export const patientFileQueryKeys = {
  all: [...patientQueryKeys.all, 'file'] as const,
  /**
   * One patient's file. With `readsCheckIns`, the read as that member gets it (with or without the
   * check-ins — PF26, bug 165); without it, the prefix that refreshes both.
   */
  detail: (organizationId: string | null, patientId: string, readsCheckIns?: boolean) =>
    readsCheckIns === undefined
      ? ([...patientFileQueryKeys.all, organizationId, patientId] as const)
      : ([
          ...patientFileQueryKeys.all,
          organizationId,
          patientId,
          readsCheckIns ? 'with-check-ins' : 'reviews-only',
        ] as const),
};

type ApiPreview = NonNullable<ApiData<'/app/contacts/{contact_id}/preview', 'get'>>;

const previewWire = wireSchema<ApiPreview>()(
  z.object({
    next_appointment: z
      .object({
        id: z.string(),
        appointment_date: z.string(),
        start_time: z.string(),
        service_label: z.string(),
      })
      .nullable(),
  }),
);

const latestCheckInWire = z.object({
  feel: z.enum(CHECKIN_FEEL_VALUES),
  score: z.number().int(),
});

const latestReviewWire = z.object({
  source: z.enum(REVIEW_SOURCE_VALUES),
  rating: z.number().int().nullable(),
});

/** The language a person asked for: their first language tag. */
function languageOf(tags: readonly string[]): PatientLanguage | null {
  return PATIENT_LANGUAGE_TAGS.find((language) => tags.includes(language)) ?? null;
}

/** No check-in read: for a member who reads no medical detail (PF26, bug 165). */
const NO_CHECK_INS = { data: [] as unknown[], meta: undefined };

/**
 * The newest check-in and review, and how many of each there are. Without `withCheckIns` the
 * check-ins are never asked for — how the patient feels is a medical detail (PF26): the feel, the
 * score and the count stay empty (bug 165).
 */
async function feedbackOf(
  patientId: string,
  withCheckIns: boolean,
): Promise<PatientFileFeedback> {
  const [checkIns, reviews] = await Promise.all([
    withCheckIns
      ? api.get('/app/patients/{patient_id}/check-ins', {
          params: { patient_id: patientId },
          query: { limit: 1, sort: 'check_in_date', order: 'desc' },
        })
      : NO_CHECK_INS,
    api.get('/app/patients/{patient_id}/reviews', {
      params: { patient_id: patientId },
      query: { limit: 1, sort: 'review_date', order: 'desc' },
    }),
  ]);
  const [checkIn] = z.array(latestCheckInWire).parse(checkIns.data ?? []);
  const [review] = z.array(latestReviewWire).parse(reviews.data ?? []);
  const total = (response: {
    data?: unknown[] | null;
    meta?: { pagination?: { estimated_total?: number | null } | null } | null;
  }) => response.meta?.pagination?.estimated_total ?? response.data?.length ?? 0;
  return {
    feel: checkIn?.feel ?? null,
    score: checkIn?.score ?? null,
    review: review ? { source: review.source, rating: review.rating } : null,
    checkIns: total(checkIns),
    reviews: total(reviews),
  };
}

/**
 * One patient's file: the record with their person, and the rail's facts — a 404 when the
 * patient is gone or in a branch the member cannot see. `checkIns` — the member reads medical
 * details (`readsMedicalDetails`): without it the check-ins are never asked for (PF26, bug 165).
 */
export async function fetchPatientFile(
  patientId: string,
  { checkIns }: { checkIns: boolean },
): Promise<PatientFile> {
  const response = await api.get('/app/patients/{patient_id}', {
    params: { patient_id: patientId },
  });
  const patient = patientWire.parse(response.data);
  const [person, preview, feedback] = await Promise.all([
    fetchContact(patient.contact_id),
    api.get('/app/contacts/{contact_id}/preview', {
      params: { contact_id: patient.contact_id },
    }),
    feedbackOf(patientId, checkIns),
  ]);
  const next = previewWire.parse(preview.data).next_appointment;
  const nextVisit: PatientNextVisit | null = next
    ? {
        appointmentId: next.id,
        date: next.appointment_date,
        startTime: next.start_time.slice(0, 5),
        serviceLabel: next.service_label,
      }
    : null;
  return {
    patient: toPatientRecord(patient, person),
    instagram: person.instagramHandles[0] ?? null,
    language: languageOf(person.preferenceTags),
    nextVisit,
    feedback,
    awaitingReply: person.isAwaitingReply,
  };
}
