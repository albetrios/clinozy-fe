import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryClient } from '@/core/http/queryClient.ts';
import type { OrganizationPermission } from '@/core/types/permissions.ts';
import type * as FeedbackApi from '@/shared/api/app/feedback-api.ts';
import { fetchPatientFile } from '@/shared/api/app/patient-file-api.ts';
import type * as PatientsApi from '@/shared/api/app/patients-api.ts';
import { updatePatient } from '@/shared/api/app/patients-api.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { rereadOrganizationQueries } from '@/shared/tenancy/organization-queries.ts';
import { PRESET_CODES } from '@/tests/utils/app-preset-codes.ts';
import { DOCTOR_NISHA } from '@/tests/utils/appointment-doubles.ts';
import {
  patientFile,
  patientRecord,
  TEST_PATIENT_ID,
} from '@/tests/utils/patient-doubles.ts';

import {
  patientFileUrl,
  renderPatientFile,
  resetPatientFile,
} from './patient-file-test-router.tsx';

/*
 * The member's role changes while a form is open over the file: the form stays with what was typed
 * (bug 45), over a page they may still see, and closes to one (bug 68); a late save moves only the
 * page it was pressed on (bug 62).
 */

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    undo: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock('@/shared/notify/index.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  notify: notifyMock,
}));
vi.mock('@/shared/api/app/patient-file-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPatientFile: vi.fn(),
}));
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchTeamDirectory: vi.fn(async () => [DOCTOR_NISHA]),
}));
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(async () => DOCTOR_NISHA.id),
}));
vi.mock('@/shared/api/app/offerings-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllOfferings: vi.fn(async () => []),
}));
vi.mock('@/shared/api/app/feedback-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof FeedbackApi>()),
  fetchPreviousCheckIn: vi.fn(async () => null),
  listPatientFeedback: vi.fn(async () => []),
}));
vi.mock('@/shared/api/app/patients-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof PatientsApi>()),
  updatePatient: vi.fn(),
}));

const at = (rest: string) => patientFileUrl(TEST_PATIENT_ID, rest);

/** The doctor's codes without some of them. */
const without = (...lost: OrganizationPermission[]) =>
  PRESET_CODES.doctor.filter((code) => !lost.includes(code));

/** The role is changed: the tab takes the codes and reads what is on screen again. */
async function roleBecomes(codes: readonly OrganizationPermission[]) {
  await act(async () => {
    useOrganizationStore.getState().setPermissions([...codes]);
    rereadOrganizationQueries('org_test', () => true);
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

/** Edit patient opened over Clinical notes by a doctor, a last name typed. */
async function typeInForm() {
  const user = userEvent.setup();
  const { router } = renderPatientFile(at('/edit?from=overview'), {
    role: 'doctor',
    client: queryClient,
  });
  const name = await screen.findByLabelText(/Last name/);
  await user.clear(name);
  await user.type(name, 'Mehta');
  await screen.findByTestId('patient-section-overview');
  return { user, router };
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ data: [], meta: {} })),
  );
  vi.mocked(fetchPatientFile).mockImplementation(async (id) =>
    patientFile({ patient: patientRecord({ id }) }),
  );
});
afterEach(() => {
  resetPatientFile();
  queryClient.clear();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const NOTES = 'patient:clinical_record:read';

describe('the role changes while a form is open over the file (bugs 45, 62, 68)', () => {
  it('Clinical notes goes from behind Edit patient: the form stays, and closes to a page they see', async () => {
    const { user, router } = await typeInForm();
    await roleBecomes(without(NOTES));
    expect(await screen.findByTestId('patient-section-timeline')).toBeInTheDocument();
    expect(screen.queryByTestId('patient-section-overview')).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe(at('/edit'));
    expect(screen.getByLabelText(/Last name/)).toHaveValue('Mehta');
    await user.click(screen.getByTestId('patient-drawer-close'));
    await user.click(await screen.findByRole('button', { name: /Discard/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(at('/timeline')));
    expect(notifyMock.info).not.toHaveBeenCalled();
  });

  it('the right to edit goes: what was typed stays to read, and nothing can be saved', async () => {
    const { router } = await typeInForm();
    await roleBecomes(without('patient:update'));
    expect(router.state.location.pathname).toBe(at('/edit'));
    expect(screen.getByLabelText(/Last name/)).toHaveValue('Mehta');
    expect(screen.queryByTestId('patient-drawer-save')).not.toBeInTheDocument();
  });

  it('the file is read again without an answer: the form stays', async () => {
    const { router } = await typeInForm();
    vi.mocked(fetchPatientFile).mockRejectedValue(new TypeError('Failed to fetch'));
    await roleBecomes(without(NOTES));
    expect(router.state.location.pathname).toBe(at('/edit'));
    expect(screen.getByLabelText(/Last name/)).toHaveValue('Mehta');
  });

  it('both go under a check-in: told once, and closing says nothing more', async () => {
    const user = userEvent.setup();
    const { router } = renderPatientFile(at('/check-ins/create?from=overview'), {
      role: 'doctor',
      client: queryClient,
    });
    await screen.findByTestId('check-in-drawer');
    await roleBecomes(without(NOTES, 'patient:update'));
    expect(screen.getByTestId('check-in-drawer')).toBeInTheDocument();
    expect(notifyMock.warning).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId('check-in-drawer-close'));
    await waitFor(() => expect(router.state.location.pathname).toBe(at('/timeline')));
    expect(screen.queryByTestId('check-in-drawer')).not.toBeInTheDocument();
    expect(notifyMock.info).not.toHaveBeenCalled();
  });

  it.each([
    ['still there: the form closes to a page they see', false],
    ['on the next patient’s file: it stays as it is', true],
  ])('a save is answered after the change, the member %s', async (_name, leaves) => {
    const { user, router } = await typeInForm();
    let answer: () => void = () => undefined;
    vi.mocked(updatePatient).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(patientRecord({ lastName: 'Mehta' }));
        }),
    );
    await user.click(screen.getByTestId('patient-drawer-save'));
    await waitFor(() => expect(updatePatient).toHaveBeenCalledTimes(1));
    await roleBecomes(without(NOTES));
    const next = patientFileUrl('pat_bharat000000000000000', '/edit');
    if (leaves) await act(() => router.navigate({ href: next }));
    await act(async () => answer());
    await waitFor(() => expect(notifyMock.success).toHaveBeenCalled());
    const open = () => screen.queryByTestId('patient-drawer');
    if (leaves) {
      expect(router.state.location.pathname).toBe(next);
      expect(open()).toBeInTheDocument();
    } else {
      await waitFor(() => expect(router.state.location.pathname).toBe(at('/timeline')));
      expect(open()).not.toBeInTheDocument();
    }
  });
});
