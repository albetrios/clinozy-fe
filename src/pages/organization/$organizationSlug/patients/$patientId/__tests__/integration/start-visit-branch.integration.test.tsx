import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchActiveBranches } from '@/shared/api/app/branches-api.ts';
import { fetchPatientFile } from '@/shared/api/app/patient-file-api.ts';
import {
  DEFAULT_APP_PREFERENCES,
  fetchMyPreferences,
} from '@/shared/api/app/preferences-api.ts';
import { DOCTOR_NISHA, TEST_BRANCH_ID } from '@/tests/utils/appointment-doubles.ts';
import { patientFile, TEST_PATIENT_ID } from '@/tests/utils/patient-doubles.ts';

import {
  patientFileUrl,
  renderPatientFile,
  resetPatientFile,
} from './patient-file-test-router.tsx';

/*
 * Start visit for a walk-in when the branch is not clear (bug 162): the member works at Main and
 * North and the header shows every branch. The file asks which branch, and the walk-in goes to
 * the server at the branch picked; a cancel sends nothing. Stubbed at the API (`fetch`).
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
const NORTH_ID = 'brn_north000000000000000';
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // Dr. Nisha works at both branches.
  fetchTeamDirectory: vi.fn(async () => [
    { ...DOCTOR_NISHA, branchIds: [TEST_BRANCH_ID, 'brn_north000000000000000'] },
  ]),
  fetchRoleDirectory: (await import('@/tests/utils/app-shell-doubles.ts'))
    .fixtureRoleDirectory,
}));
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(async () => DOCTOR_NISHA.id),
}));
vi.mock('@/shared/api/app/offerings-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchAllOfferings: vi.fn(async () => []),
}));
vi.mock('@/shared/api/app/branches-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchActiveBranches: vi.fn(),
}));
vi.mock('@/shared/api/app/preferences-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchMyPreferences: vi.fn(),
}));

const branch = (id: string, name: string, isMain: boolean) => ({
  id,
  name,
  tone: 'sage' as const,
  isMain,
  opensAt: '09:00',
  closesAt: '20:00',
  workingDays: ['mon' as const, 'tue' as const, 'wed' as const],
  reviewLink: null,
  defaultDoctorId: null,
});

/** The bodies of every `POST /app/appointments` sent. */
let posted: unknown[];

/** Every read answers an empty list: no visit open, no booking today. */
async function answer(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request =
    input instanceof Request
      ? input
      : new Request(new URL(String(input), 'http://localhost'), init);
  const path = new URL(request.url).pathname.replace('/api/v1', '');
  if (request.method === 'POST' && path === '/app/appointments') {
    posted.push(await request.json());
    return Response.json({ error: { detail: 'stop here' } }, { status: 503 });
  }
  return Response.json({ data: [], meta: {} });
}

beforeEach(() => {
  posted = [];
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  vi.stubGlobal('fetch', vi.fn(answer));
  vi.mocked(fetchPatientFile).mockResolvedValue(patientFile());
  vi.mocked(fetchActiveBranches).mockResolvedValue([
    branch(TEST_BRANCH_ID, 'Main', true),
    branch(NORTH_ID, 'North', false),
  ]);
  // Every branch in the header.
  vi.mocked(fetchMyPreferences).mockResolvedValue({
    ...DEFAULT_APP_PREFERENCES,
    branchFilter: [],
  });
});
afterEach(() => {
  resetPatientFile();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

/** The file of a Main patient, and a click on Start visit. */
async function clickStartVisit() {
  const user = userEvent.setup();
  renderPatientFile(patientFileUrl(TEST_PATIENT_ID, '/visits'));
  await user.click(await screen.findByTestId('patient-file-start-visit'));
  return user;
}

describe('Start visit when the branch is not clear (bug 162)', () => {
  it('asks which branch, and books the walk-in at the branch picked: North', async () => {
    const user = await clickStartVisit();
    await screen.findByTestId('branch-choice-dialog');
    expect(posted).toHaveLength(0);
    await user.click(screen.getByTestId(`branch-choice-option-${NORTH_ID}`));
    await user.click(screen.getByTestId('branch-choice-confirm'));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      branch_id: NORTH_ID,
      doctor_membership_id: DOCTOR_NISHA.id,
      is_walk_in: true,
    });
  });

  it('Esc sends nothing and says nothing', async () => {
    const user = await clickStartVisit();
    await screen.findByTestId('branch-choice-dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('branch-choice-dialog')).toBeNull());
    await waitFor(() =>
      expect(screen.getByTestId('patient-file-start-visit')).toBeEnabled(),
    );
    expect(posted).toHaveLength(0);
    expect(notifyMock.error).not.toHaveBeenCalled();
  });
});
