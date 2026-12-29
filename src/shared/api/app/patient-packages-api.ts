import { z } from 'zod';

import { api } from '@/core/http/api.ts';
import { pageOf } from '@/core/http/pagination.ts';
import { collectAllPages } from '@/shared/api/fetch-all-pages.ts';

import {
  patientOfferingWire,
  type PatientPackageChange,
  type PatientPackageRow,
  type PatientPurchaseRow,
  toPatientPackageRow,
  toPatientPurchaseRow,
} from './patient-packages-contracts.ts';
import { patientQueryKeys } from './patients-api.ts';

/*
 * A patient's bought offerings on clinozy-be (`/app/patients/:patient_id/offerings`,
 * api-integration §5.4): the packages, the plan card's last purchases, and a package's change
 * of validity or sessions (`PATCH`, `payment:update`). Bought only by invoicing (G4); the
 * sessions move only with treatments (§6 #20).
 */

/** TanStack Query keys for a patient's bought offerings — under the patients' key. */
export const patientPackageQueryKeys = {
  all: [...patientQueryKeys.all, 'packages'] as const,
  patient: (organizationId: string | null, patientId: string) =>
    [...patientPackageQueryKeys.all, organizationId, patientId] as const,
  /** Every bought offering, single treatments too — under the patient's packages as well. */
  bought: (organizationId: string | null, patientId: string) =>
    [...patientPackageQueryKeys.patient(organizationId, patientId), 'bought'] as const,
  /** The last purchases — under the patient's packages, so a change refreshes both. */
  purchases: (organizationId: string | null, patientId: string) =>
    [...patientPackageQueryKeys.patient(organizationId, patientId), 'purchases'] as const,
};

/** The most one page of a patient's offerings takes. */
const PAGE_SIZE = 100;

/** How many lines "<first>’s last purchases" lists (H:2819). */
const PURCHASE_LINES = 6;

/** Every bought offering of a patient, newest first (every page) — its packages alone, or every kind. */
async function listBoughtOfferings<Row>(
  patientId: string,
  {
    packagesOnly,
    toRow,
  }: { packagesOnly: boolean; toRow: (row: z.output<typeof patientOfferingWire>) => Row },
): Promise<Row[]> {
  return collectAllPages(
    async (after) => {
      const response = await api.get('/app/patients/{patient_id}/offerings', {
        params: { patient_id: patientId },
        query: {
          ...(packagesOnly && { is_package: 'true' as const }),
          sort: 'created_at',
          order: 'desc',
          limit: PAGE_SIZE,
          after: after ?? undefined,
        },
      });
      return {
        rows: z
          .array(patientOfferingWire)
          .parse(response.data ?? [])
          .map(toRow),
        next: pageOf(response.meta?.pagination).next,
      };
    },
    packagesOnly ? 'patient-packages' : 'patient-bought-offerings',
  );
}

/** Every package a patient holds, newest first (`is_package=true`, every page). */
export function listPatientPackages(patientId: string): Promise<PatientPackageRow[]> {
  return listBoughtOfferings(patientId, {
    packagesOnly: true,
    toRow: toPatientPackageRow,
  });
}

/**
 * Every bought offering a session can be recorded on, newest first — the packages and the single
 * treatments paid ahead (every page).
 */
export function listPatientBoughtOfferings(
  patientId: string,
): Promise<PatientPurchaseRow[]> {
  return listBoughtOfferings(patientId, {
    packagesOnly: false,
    toRow: toPatientPurchaseRow,
  });
}

/** The patient's last six bought offerings, every kind, newest first — one page. */
export async function listPatientPurchases(
  patientId: string,
): Promise<PatientPurchaseRow[]> {
  const response = await api.get('/app/patients/{patient_id}/offerings', {
    params: { patient_id: patientId },
    query: { sort: 'created_at', order: 'desc', limit: PURCHASE_LINES },
  });
  return z
    .array(patientOfferingWire)
    .parse(response.data ?? [])
    .map(toPatientPurchaseRow);
}

/**
 * Change a package's validity or sessions — `400` names `valid_until` (before its invoice's
 * date) or `sessions_total` (below what was spent); `409 record_changed` when it changed since
 * `expectedUpdatedAt`.
 */
export async function updatePatientPackage({
  patientId,
  packageId,
  change,
  expectedUpdatedAt,
  idempotencyKey,
}: {
  patientId: string;
  packageId: string;
  change: PatientPackageChange;
  expectedUpdatedAt: string;
  idempotencyKey: string;
}): Promise<PatientPackageRow> {
  const response = await api.patch(
    '/app/patients/{patient_id}/offerings/{patient_offering_id}',
    {
      params: { patient_id: patientId, patient_offering_id: packageId },
      body: {
        ...(change.validUntil !== undefined && { valid_until: change.validUntil }),
        ...(change.sessionsTotal !== undefined && {
          sessions_total: change.sessionsTotal,
        }),
        expected_updated_at: expectedUpdatedAt,
      },
      idempotencyKey,
    },
  );
  return toPatientPackageRow(patientOfferingWire.parse(response.data));
}
