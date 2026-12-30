import { useQueryClient } from '@tanstack/react-query';

import { readNow } from '@/core/http/queryClient.ts';
import {
  fetchPatientFile,
  patientFileQueryKeys,
} from '@/shared/api/app/patient-file-api.ts';
import { useAppQuery } from '@/shared/hooks/useAppQuery/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

/**
 * One patient's file — the record with their person and the rail facts (KICKOFF §6.6, on
 * clinozy-be). Idle without an id or an organization. No toast of its own: the file says "Patient
 * not found" and goes back to the list on a 404, and says any other failure in its place — or, over
 * a file on screen, in the list-error toast (`useListLoadError`).
 */
export function usePatientFile(patientId: string | undefined) {
  const organizationId = useOrganizationStore((state) => state.organizationId);
  return useAppQuery({
    queryKey: patientFileQueryKeys.detail(organizationId, patientId ?? ''),
    queryFn: () => fetchPatientFile(patientId ?? ''),
    enabled: Boolean(patientId) && organizationId !== null,
    // The file renders this failure itself (see above).
    notifyOnError: false,
  });
}

/**
 * Read a patient's file from the server now, past the copy on screen — for a write that must know
 * what a colleague has just saved (an allergy). A failed read rejects, and says nothing itself.
 */
export function useLoadPatientFile() {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationStore((state) => state.organizationId);
  return (patientId: string) =>
    readNow(queryClient, {
      queryKey: patientFileQueryKeys.detail(organizationId, patientId),
      queryFn: () => fetchPatientFile(patientId),
      staleTime: 0,
    });
}
