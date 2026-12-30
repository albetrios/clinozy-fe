import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PATIENT_FILE_SECTIONS } from '@/shared/app/patient-file-sections.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import {
  patientFile,
  patientRecord,
  TEST_PATIENT_ID,
} from '@/tests/utils/patient-doubles.ts';

const { fetchPatientFile, listRxMedicines } = vi.hoisted(() => ({
  fetchPatientFile: vi.fn(),
  listRxMedicines: vi.fn(),
}));
vi.mock('@/shared/api/app/patient-file-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPatientFile,
}));
vi.mock('@/shared/api/app/prescriptions-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listRxMedicines,
}));

import { PatientFileContext } from '../../patient-file-context.ts';
import { useRxAllergyCheck } from './useRxAllergyCheck.ts';

const fileWith = (allergies: string[] | null) =>
  patientFile({ patient: patientRecord({ allergies }) });
const line = (medicineName: string) => ({ medicineName, medicineId: null });

/** The check in Priya's file, whose copy on screen lists no allergy. */
function openCheck() {
  const client = new QueryClient();
  const context = {
    patientId: TEST_PATIENT_ID,
    file: fileWith([]),
    section: 'timeline' as const,
    viewable: PATIENT_FILE_SECTIONS,
    masked: true,
    toggleMasked: () => undefined,
    photos: { pick: () => undefined, capture: () => undefined, upload: () => undefined },
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <PatientFileContext.Provider value={context}>
        {children}
      </PatientFileContext.Provider>
    </QueryClientProvider>
  );
  return renderHook(() => useRxAllergyCheck(), { wrapper }).result.current;
}

beforeEach(() => {
  vi.resetAllMocks();
  signInTestMember();
  useOrganizationStore
    .getState()
    .setPermissions(['organization:read', 'patient:read', 'medicine:read']);
});
afterEach(() => useOrganizationStore.getState().clearOrganization());

describe('useRxAllergyCheck (bug 69, PF22)', () => {
  it('reads the allergies from the server each time, not from the screen', async () => {
    const check = openCheck();
    listRxMedicines.mockResolvedValue([]);
    fetchPatientFile.mockResolvedValueOnce(fileWith([]));
    expect(await check([line('Amoxycillin 500')])).toEqual({ state: 'clear' });
    // Nothing to match: the store is not asked
    expect(listRxMedicines).not.toHaveBeenCalled();
    fetchPatientFile.mockResolvedValueOnce(fileWith(['Penicillin']));
    expect(await check([line('Amoxycillin 500')])).toMatchObject({
      state: 'matches',
      match: { medicineName: 'Amoxycillin 500', allergies: ['Penicillin'] },
    });
  });

  it('matches by name although the store cannot be read, and never calls the rest clear', async () => {
    const check = openCheck();
    fetchPatientFile.mockResolvedValue(fileWith(['Penicillin']));
    listRxMedicines.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await check([line('Amoxycillin 500')])).toMatchObject({ state: 'matches' });
    expect(await check([line('Mystery brand')])).toEqual({ state: 'unread' });
  });

  it('tells a member who may not see the allergies nothing', async () => {
    fetchPatientFile.mockResolvedValue(fileWith(null));
    expect(await openCheck()([line('Amoxycillin 500')])).toEqual({ state: 'clear' });
  });
});
