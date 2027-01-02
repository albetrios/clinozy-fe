import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/api/app/patient-file-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPatientFile: vi.fn(),
}));
import { queryClient } from '@/core/http/queryClient.ts';
import { fetchPatientFile } from '@/shared/api/app/patient-file-api.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { PRESET_CODES } from '@/tests/utils/app-preset-codes.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { patientFile, TEST_PATIENT_ID } from '@/tests/utils/patient-doubles.ts';

import { useCachedPatientFile, usePatientFile } from './usePatientFile.ts';

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.resetAllMocks();
  signInTestMember();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  client.clear();
  useOrganizationStore.getState().clearOrganization();
});

describe('usePatientFile', () => {
  it('reads the patient and the rail facts', async () => {
    vi.mocked(fetchPatientFile).mockResolvedValue(patientFile());
    const { result } = renderHook(() => usePatientFile(TEST_PATIENT_ID), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fetchPatientFile).toHaveBeenCalledWith(TEST_PATIENT_ID, expect.any(Object));
    expect(result.current.data?.patient.firstName).toBe('Priya');
  });

  it.each([
    ['marketing', false],
    ['front_desk', true],
    ['doctor', true],
  ] as const)(
    'asks for the check-ins only for a member who reads medical details — %s: %s (PF26, bug 165)',
    async (role, checkIns) => {
      useOrganizationStore.getState().setPermissions([...PRESET_CODES[role]]);
      vi.mocked(fetchPatientFile).mockResolvedValue(patientFile());
      const { result } = renderHook(() => usePatientFile(TEST_PATIENT_ID), { wrapper });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(fetchPatientFile).toHaveBeenCalledWith(TEST_PATIENT_ID, { checkIns });
    },
  );

  it.each(['marketing', 'doctor'] as const)(
    'the cached file is the one this member read — %s (bugs 165, 190)',
    async (role) => {
      useOrganizationStore.getState().setPermissions([...PRESET_CODES[role]]);
      vi.mocked(fetchPatientFile).mockResolvedValue(patientFile());
      const { result } = renderHook(
        () => ({ read: usePatientFile(TEST_PATIENT_ID), cached: useCachedPatientFile() }),
        { wrapper },
      );
      expect(result.current.cached(TEST_PATIENT_ID)).toBeUndefined();
      await waitFor(() => expect(result.current.read.isSuccess).toBe(true));
      expect(result.current.cached(TEST_PATIENT_ID)).toBe(result.current.read.data);
      expect(fetchPatientFile).toHaveBeenCalledTimes(1);
    },
  );

  it('stays idle without an id', () => {
    const { result } = renderHook(() => usePatientFile(undefined), { wrapper });
    expect(result.current.fetchStatus).toBe('idle');
    expect(fetchPatientFile).not.toHaveBeenCalled();
  });

  it('does not retry a patient that is gone', async () => {
    vi.mocked(fetchPatientFile).mockRejectedValue(
      new HttpError('Not found', 404, '/api/v1/app/patients/pat', 'GET'),
    );
    // The app's own policy: an answered read is not asked again.
    client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
    const { result } = renderHook(() => usePatientFile(TEST_PATIENT_ID), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(fetchPatientFile).toHaveBeenCalledTimes(1);
  });
});
