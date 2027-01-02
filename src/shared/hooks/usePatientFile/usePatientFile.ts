import { useQueryClient } from '@tanstack/react-query';

import { readNow } from '@/core/http/queryClient.ts';
import { readsMedicalDetails } from '@/shared/api/app/patient-allergies.ts';
import {
  fetchPatientFile,
  patientFileQueryKeys,
} from '@/shared/api/app/patient-file-api.ts';
import type { PatientFile } from '@/shared/api/app/patient-file-contracts.ts';
import { useAppAccess } from '@/shared/hooks/useAppAccess/index.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

/**
 * Whether the member's file read asks for the check-ins — the codes in force (a View-as preview's
 * too) read medical details (PF26, `readsMedicalDetails`). Until access answers, it does not: how a
 * patient feels never reaches a member who may not see it (bug 165).
 */
export function usePatientFileReadsCheckIns(): boolean {
  const access = useAppAccess();
  return access.isResolved && readsMedicalDetails(access);
}

/**
 * One patient's file — the record with their person and the rail facts (KICKOFF §6.6, on
 * clinozy-be). Idle without an id or an organization. No toast of its own: the file says "Patient
 * not found" and goes back to the list on a 404, and says any other failure in its place — or, over
 * a file on screen, in the list-error toast (`useListLoadError`).
 */
export function usePatientFile(patientId: string | undefined) {
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const checkIns = usePatientFileReadsCheckIns();
  return useAppQuery({
    queryKey: patientFileQueryKeys.detail(organizationId, patientId ?? '', checkIns),
    queryFn: () => fetchPatientFile(patientId ?? '', { checkIns }),
    enabled: Boolean(patientId) && organizationId !== null,
    // The file renders this failure itself (see above).
    notifyOnError: false,
  });
}

/**
 * A patient's file as the cache holds it now, as this member reads it — newer than the copy on
 * screen when a read has just landed; undefined when none is held. Asks the server nothing.
 */
export function useCachedPatientFile() {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const checkIns = usePatientFileReadsCheckIns();
  return (patientId: string) =>
    queryClient.getQueryData<PatientFile>(
      patientFileQueryKeys.detail(organizationId, patientId, checkIns),
    );
}

/**
 * Read a patient's file from the server now, past the copy on screen — for a write that must know
 * what a colleague has just saved (an allergy). A failed read rejects, and says nothing itself.
 */
export function useLoadPatientFile() {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  const checkIns = usePatientFileReadsCheckIns();
  return (patientId: string) =>
    readNow(queryClient, {
      queryKey: patientFileQueryKeys.detail(organizationId, patientId, checkIns),
      queryFn: () => fetchPatientFile(patientId, { checkIns }),
      staleTime: 0,
    });
}
