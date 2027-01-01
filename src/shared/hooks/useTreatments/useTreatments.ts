import { useQueryClient } from '@tanstack/react-query';

import { readBeforeSaving } from '@/core/http/queryClient.ts';
import {
  bookableTreatmentsOf,
  offeringNamed,
} from '@/shared/api/app/appointments-contracts.ts';
import { fetchAllOfferings, offeringQueryKeys } from '@/shared/api/app/offerings-api.ts';
import {
  listPatientBoughtOfferings,
  patientPackageQueryKeys,
} from '@/shared/api/app/patient-packages-api.ts';
import { purchaseToSpend } from '@/shared/api/app/patient-packages-contracts.ts';
import { patientQueryKeys } from '@/shared/api/app/patients-api.ts';
import { taskQueryKeys } from '@/shared/api/app/tasks-api.ts';
import { doneSessionsOf, sessionNumberOf } from '@/shared/api/app/treatment-sessions.ts';
import {
  createTreatment,
  listPatientTreatments,
  listTreatmentCheckIns,
  listVisitTreatmentsToBill,
  reverseTreatment,
  treatmentQueryKeys,
  updateTreatment,
} from '@/shared/api/app/treatments-api.ts';
import type {
  TreatmentCreateInput,
  TreatmentFields,
  TreatmentRecord,
} from '@/shared/api/app/treatments-contracts.ts';
import { VISIT_WRITE_KEYS } from '@/shared/api/app/visits-api.ts';
import { useAppMutation } from '@/shared/hooks/useAppMutation/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import type { CrudMutationOptions } from '@/shared/hooks/useCreate/index.ts';
import { useOrganizationId } from '@/shared/store/useOrganizationStore/index.ts';

/**
 * What a treatment write refreshes: every patient read (the sessions, the packages whose sessions
 * the server spends or gives back, the file's conversion on a first session), the person's
 * activity (the server's `system` entry) and the tasks (the aftercare call follows the session).
 */
const TREATMENT_WRITE_KEYS = [
  patientQueryKeys.all,
  // The person's thread (`messageQueryKeys`), named here so the hook does not load the
  // messages module — it still reads the fixture world.
  ['app', 'messages'],
  taskQueryKeys.all,
];

// ── Reads ──

/**
 * A visit's sessions still to bill, oldest first (`GET …/treatments?appointment_id=
 * &is_billed=false`) — the Invoice drawer's "Create invoice from visit"; idle without a patient
 * and a visit.
 */
export function useVisitTreatmentsToBill(
  patientId: string | null,
  appointmentId: string | null,
) {
  const organizationId = useOrganizationId();
  return useAppQuery({
    queryKey: treatmentQueryKeys.toBill(
      organizationId,
      patientId ?? '',
      appointmentId ?? '',
    ),
    queryFn: () => listVisitTreatmentsToBill(patientId ?? '', appointmentId ?? ''),
    enabled: Boolean(patientId) && Boolean(appointmentId) && organizationId !== null,
    // A bill starts from it: another desk may have billed a session since the last read.
    staleTime: 0,
  });
}

/**
 * One patient's sessions, newest first, reversed ones included (`GET …/treatments`, every page);
 * idle without a patient or an organization, or while `enabled` is false — a reader without
 * `patient_treatment:read` passes it. A screen another room writes under (the visit flow, bug
 * 159) asks again on each opening and on a poll; the sessions on screen stay while it reads.
 */
export function usePatientTreatments(
  patientId: string,
  {
    enabled = true,
    notifyOnError = true,
    refetchInterval,
    refetchOnMount,
  }: {
    enabled?: boolean;
    /** Off where the screen shows the failure in place (the Treatments section's Retry). */
    notifyOnError?: boolean;
    /** Read again this often, in ms, while the tab is visible (default: no polling). */
    refetchInterval?: number;
    /** `'always'`: read again on each opening, however fresh the cached copy (default: when stale). */
    refetchOnMount?: boolean | 'always';
  } = {},
) {
  const organizationId = useOrganizationId();
  return useAppQuery({
    queryKey: treatmentQueryKeys.patient(organizationId, patientId),
    queryFn: () => listPatientTreatments(patientId),
    enabled: enabled && patientId !== '' && organizationId !== null,
    notifyOnError,
    ...(refetchInterval !== undefined ? { refetchInterval } : {}),
    ...(refetchOnMount !== undefined ? { refetchOnMount } : {}),
  });
}

/**
 * A session's check-ins, newest first — the edit drawer's "Feedback on this treatment"; idle
 * without a session. The drawer shows the line in place, so a failure there is quiet.
 */
export function useTreatmentFeedback(patientId: string, treatmentId: string | null) {
  const organizationId = useOrganizationId();
  return useAppQuery({
    queryKey: treatmentQueryKeys.checkIns(organizationId, patientId, treatmentId ?? ''),
    queryFn: () => listTreatmentCheckIns(patientId, treatmentId ?? ''),
    enabled: treatmentId !== null && patientId !== '' && organizationId !== null,
    // The drawer says "No check-in yet" while it has none; nothing else waits on it.
    notifyOnError: false,
  });
}

// ── Writes ──

/** What a new session sends: whose it is and its fields. */
export interface TreatmentCreateVars {
  patientId: string;
  input: TreatmentCreateInput;
}

/**
 * Record a session — not optimistic (the drawer shows "Saving…"); the caller raises its toast
 * ("Treatment saved", "Session 2 added"). One for a package spends a session of it on the server.
 */
export function useCreateTreatment(
  options: CrudMutationOptions<TreatmentRecord, TreatmentCreateVars> = {},
) {
  return useAppMutation<TreatmentRecord, TreatmentCreateVars>({
    mutationFn: ({ patientId, input }, action) =>
      createTreatment({ patientId, input, ...action }),
    // A session at the patient's open visit: the visit flow and Today's floor read it again.
    invalidateKeys: [...TREATMENT_WRITE_KEYS, ...VISIT_WRITE_KEYS],
    ...options,
  });
}

/** What the next session of a treatment sends: the session it follows and its fields. */
export interface TreatmentNextVars {
  patientId: string;
  /** The session it follows: its offering and the purchase it spent. */
  after: Pick<TreatmentRecord, 'name' | 'offeringId' | 'packageId'>;
  input: Omit<TreatmentCreateInput, 'packageId' | 'offeringId' | 'sessionNumber'>;
}

/**
 * Record the next session of a treatment in one tap — "⚡ Repeat", "Copy as next session" — on the
 * purchase that pays it (`purchaseToSpend`), read as the server has it now: one bought at another
 * desk a moment ago is spent, and a read that fails records nothing. Off a package it is the next
 * after the patient's sessions of that treatment, not after the one it copies. A session saved by name alone
 * is linked when the price list has that name; one the clinic no longer sells keeps its name alone.
 */
export function useCreateNextTreatment(
  options: CrudMutationOptions<TreatmentRecord, TreatmentNextVars> = {},
) {
  const client = useQueryClient();
  const organizationId = useOrganizationId();
  return useAppMutation<TreatmentRecord, TreatmentNextVars>({
    mutationFn: async ({ patientId, after, input }, action) => {
      const [purchases, sessions, offerings] = await Promise.all([
        readBeforeSaving(client, {
          queryKey: patientPackageQueryKeys.bought(organizationId, patientId),
          queryFn: () => listPatientBoughtOfferings(patientId),
          staleTime: 0,
        }),
        readBeforeSaving(client, {
          queryKey: treatmentQueryKeys.patient(organizationId, patientId),
          queryFn: () => listPatientTreatments(patientId),
          staleTime: 0,
        }),
        readBeforeSaving(client, {
          queryKey: offeringQueryKeys.list(organizationId),
          queryFn: fetchAllOfferings,
          staleTime: 5 * 60_000,
          // The list only names it: without it the session goes as it was, for the server to judge.
        }).catch(() => null),
      ]);
      const names = bookableTreatmentsOf(offerings ?? []);
      const wanted = after.offeringId ?? offeringNamed(names, after.name);
      const purchase = purchaseToSpend(purchases, {
        offeringId: wanted,
        purchaseId: after.packageId,
      });
      // One the clinic no longer sells is refused: its session is recorded by name.
      const sold =
        !offerings || offerings.some((row) => row.id === wanted && row.isActive);
      const offeringId = purchase || sold ? wanted : null;
      return createTreatment({
        patientId,
        input: {
          ...input,
          offeringId,
          packageId: purchase?.id ?? null,
          sessionNumber: sessionNumberOf(doneSessionsOf(sessions, names), {
            offeringId: wanted,
            name: after.name,
          }),
        },
        ...action,
      });
    },
    invalidateKeys: [...TREATMENT_WRITE_KEYS, ...VISIT_WRITE_KEYS],
    ...options,
  });
}

/** A session save: the session as the drawer read it, and its fields. */
export interface TreatmentUpdateVars {
  treatment: TreatmentRecord;
  fields: TreatmentFields;
}

/**
 * Save a session's changes — refused when someone saved it meanwhile (`409 record_changed`, the
 * drawer's Reload) or once it is reversed. No toast of its own: the drawer raises "Treatment saved".
 */
export function useUpdateTreatment(
  options: CrudMutationOptions<TreatmentRecord, TreatmentUpdateVars> = {},
) {
  return useAppMutation<TreatmentRecord, TreatmentUpdateVars>({
    mutationFn: ({ treatment, fields }, action) =>
      updateTreatment({ treatment, fields, ...action }),
    invalidateKeys: TREATMENT_WRITE_KEYS,
    ...options,
  });
}

/** A reverse: the session and the reason the confirm composed. */
export interface TreatmentReverseVars {
  treatment: TreatmentRecord;
  reason: string;
}

/**
 * Reverse a session (in place of the design's delete + Undo): the row stays, marked reversed, and
 * a package session it spent comes back. Final, so its toast — the caller's — has no Undo (Q7).
 */
export function useReverseTreatment(
  options: CrudMutationOptions<TreatmentRecord, TreatmentReverseVars> = {},
) {
  return useAppMutation<TreatmentRecord, TreatmentReverseVars>({
    mutationFn: ({ treatment, reason }, action) =>
      reverseTreatment({ treatment, reason, ...action }),
    invalidateKeys: TREATMENT_WRITE_KEYS,
    ...options,
  });
}
