import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as PatientsApi from '@/shared/api/app/patients-api.ts';
import { fetchPatient } from '@/shared/api/app/patients-api.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { CrossRoomDialogContext } from '@/shared/hooks/useCrossRoomDialog/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { holdPreset } from '@/tests/utils/app-preset-codes.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import { axeForDialog } from '@/tests/utils/axe-for-dialog.ts';
import { patientRecord, TEST_PATIENT_ID } from '@/tests/utils/patient-doubles.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { PatientEditOverList } from './PatientEditOverList.tsx';

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));
vi.mock('@/shared/notify/index.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  notify: notifyMock,
}));
vi.mock('@/shared/api/app/patients-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof PatientsApi>()),
  fetchPatient: vi.fn(),
}));

/** The form as the cross-room host renders it over the list. */
function renderOverList() {
  signInTestMember();
  holdPreset('front_desk');
  const close = vi.fn();
  const pathname = `/organization/acme/patients/${TEST_PATIENT_ID}/edit`;
  const params = { organizationSlug: 'acme', patientId: TEST_PATIENT_ID };
  const view = renderWithProviders(
    <CrossRoomDialogContext.Provider
      value={{ pathname, params, search: { from: 'patients' }, close }}
    >
      <PatientEditOverList />
    </CrossRoomDialogContext.Provider>,
  );
  return { ...view, close };
}

beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(() => useOrganizationStore.getState().clearOrganization());

describe('PatientEditOverList (bug 68)', () => {
  it('opens the patient’s form, and closes to the list', async () => {
    vi.mocked(fetchPatient).mockResolvedValue(patientRecord());
    const { baseElement, close } = renderOverList();
    expect(await screen.findByLabelText(/First name/)).toHaveValue('Priya');
    expect(await axeForDialog(baseElement)).toHaveNoViolations();
    await userEvent.setup().click(screen.getByTestId('patient-drawer-close'));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('says why the patient could not be read, in the form’s place', async () => {
    vi.mocked(fetchPatient).mockRejectedValue(new TypeError('Failed to fetch'));
    const { close } = renderOverList();
    const drawer = await screen.findByTestId('patient-drawer');
    expect(
      await within(drawer).findByRole('button', { name: 'Try again' }),
    ).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
  });

  it('goes back to the list when the patient is gone', async () => {
    vi.mocked(fetchPatient).mockRejectedValue(
      new HttpError('Not Found', 404, '/app/patients/x', 'GET'),
    );
    const { close } = renderOverList();
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(notifyMock.info).toHaveBeenCalledWith(
      'Patient not found · it may have been deleted',
    );
    expect(screen.queryByTestId('patient-drawer')).not.toBeInTheDocument();
  });
});
