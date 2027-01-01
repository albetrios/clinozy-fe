import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { queryClient } from '@/core/http/queryClient.ts';
import type { OrganizationPermission } from '@/core/types/permissions.ts';
import { fetchPatientFile } from '@/shared/api/app/patient-file-api.ts';
import { clearAccessToken, setAccessToken } from '@/shared/auth/token.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { type MeContext, meContextQueryKey } from '@/shared/tenancy/me-context.ts';
import {
  resetOrganizationAccessFollowForTests,
  startOrganizationAccessFollow,
} from '@/shared/tenancy/organization-access.ts';
import { deriveOrgContext } from '@/shared/tenancy/organization-context.ts';
import { PRESET_CODES } from '@/tests/utils/app-preset-codes.ts';
import { fsi } from '@/tests/utils/bidi-marks.ts';
import {
  patientFile,
  patientRecord,
  TEST_PATIENT_ID,
} from '@/tests/utils/patient-doubles.ts';

import {
  patientFileUrl,
  renderPatientFile,
  resetPatientFile,
} from '../__tests__/integration/patient-file-test-router.tsx';
import {
  prescriptionRecord,
  resetRxWorld,
  rxServerApi,
  rxWorld,
  TEST_PRESCRIPTION_ID,
} from './__tests__/integration/prescription-doubles.ts';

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
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => 'desktop',
  readViewportTier: () => 'desktop',
}));
vi.mock('@/shared/api/app/prescriptions-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...(await import('./__tests__/integration/prescription-doubles.ts')).rxServerApi,
}));
vi.mock('@/shared/api/app/patient-file-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPatientFile: vi.fn(),
}));
const { readAllergies, updateAllergies } = vi.hoisted(() => ({
  readAllergies: vi.fn(),
  updateAllergies: vi.fn(),
}));
vi.mock('@/shared/api/app/patients-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPatientAllergies: readAllergies,
  updatePatientAllergies: updateAllergies,
}));
vi.mock('@/shared/api/app/invoices-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchInvoiceTotals: vi.fn(async () => ({ due: 0, paid: 0, count: 0 })),
}));
vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPersonAppointments: vi.fn(async () => []),
}));
vi.mock('@/shared/api/app/directory-api.ts', async (importOriginal) => {
  const { DOCTOR_NISHA } = await import('@/tests/utils/appointment-doubles.ts');
  return {
    ...(await importOriginal<object>()),
    fetchTeamDirectory: vi.fn(async () => [DOCTOR_NISHA]),
    // The roles the team doubles hold (Doctor): who may be a record's doctor.
    fetchRoleDirectory: (await import('@/tests/utils/app-shell-doubles.ts'))
      .fixtureRoleDirectory,
  };
});
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(async () => 'mem_nisha0000000000000000'),
}));

const RIGHT_LOST =
  'Your role no longer lets you write prescriptions. What you typed stays here to read, but it can’t be saved.';
const AT = '2026-01-01T00:00:00.000Z';
const ROLE: readonly OrganizationPermission[] = [
  ...new Set<OrganizationPermission>([
    ...PRESET_CODES.doctor,
    'offering:export',
    'patient_prescription:read',
    'patient_prescription:create',
    'patient_prescription:update',
  ]),
];

/** What clinozy-be answers on me/context for the member's role in the test clinic. */
function contextOf(codes: readonly OrganizationPermission[]): MeContext {
  return {
    user: {
      id: 'usr_test',
      email: 'member@clinic.test',
      isEmailVerified: true,
      isMfaEnabled: false,
      firstName: 'Nisha',
      lastName: null,
      avatarUrl: null,
      status: 'ACTIVE',
      createdAt: AT,
      updatedAt: AT,
    },
    activeOrganization: {
      id: 'org_test',
      name: 'Acme',
      slug: 'acme',
      type: 'TEAM',
      status: 'ACTIVE',
      logoUrl: null,
      createdAt: AT,
      updatedAt: AT,
    } as MeContext['activeOrganization'],
    myPermissions: [...codes],
    globalRole: null,
    deploymentFlags: { personalOrganizations: false, teamOrganizations: true },
    personalOrganizationId: null,
  };
}

/** An owner changes the role: the tab's next read of me/context names these permissions. */
async function roleBecomes(codes: readonly OrganizationPermission[]) {
  await act(async () => {
    queryClient.setQueryData(meContextQueryKey, contextOf(codes));
    // The re-read goes out in a task of its own, and its answers land after it.
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}
const without = (...lost: OrganizationPermission[]) =>
  ROLE.filter((code) => !lost.includes(code));

const drawer = () => screen.getByTestId('rx-drawer');
/** Each line as it stands: its words, and what its fields hold. */
const lines = () =>
  within(drawer())
    .getAllByTestId('rx-items-row')
    .map((row) =>
      [row.textContent, ...[...row.querySelectorAll('input')].map((it) => it.value)].join(
        '|',
      ),
    );
const saveButton = () => within(drawer()).queryByTestId('rx-drawer-save');

/** The drawer at `rest` with two medicines typed, and the drawer element it stays. */
async function typeTwo(rest: string) {
  const user = userEvent.setup();
  renderPatientFile(patientFileUrl(TEST_PATIENT_ID, `/prescriptions${rest}`), {
    codes: ROLE,
    client: queryClient,
  });
  await screen.findByTestId('rx-drawer');
  const line = await screen.findByTestId('rx-quick-line-input');
  await user.type(line, 'Azithral 500 1-0-1 5d{Enter}');
  await user.type(line, 'Cetzine 0-0-1 5d{Enter}');
  return { user, opened: drawer(), typed: lines() };
}

let stop: () => void = () => undefined;

beforeEach(() => {
  for (const fn of Object.values(notifyMock)) fn.mockReset();
  resetRxWorld({ prescriptions: [prescriptionRecord()] });
  readAllergies.mockReset();
  readAllergies.mockRejectedValue(new TypeError('Failed to fetch'));
  updateAllergies.mockReset();
  rxServerApi.createPrescription.mockClear();
  vi.mocked(fetchPatientFile).mockReset();
  vi.mocked(fetchPatientFile).mockResolvedValue(patientFile());
  resetOrganizationAccessFollowForTests();
  setAccessToken('header.payload.signature');
  queryClient.setQueryData(meContextQueryKey, contextOf(ROLE));
  deriveOrgContext(contextOf(ROLE));
  stop = startOrganizationAccessFollow({ revalidate: vi.fn() });
});
afterEach(() => {
  // The screen first: still mounted, it would read again into the next test's cache
  cleanup();
  stop();
  clearAccessToken();
  resetPatientFile();
  queryClient.clear();
  vi.useRealTimers();
});

describe('a role changed while a prescription is being written (bug 45)', () => {
  it.each([
    ['a new prescription', '/create'],
    ['a draft open for editing', `/${TEST_PRESCRIPTION_ID}/edit`],
  ])('an unrelated right taken away leaves every line of %s', async (_what, rest) => {
    const { opened, typed } = await typeTwo(rest);
    expect(typed.filter((name) => /Azithral|Cetzine/.test(name))).toHaveLength(2);
    rxServerApi.listPatientPrescriptions.mockClear();
    await roleBecomes(without('offering:export'));
    // What is on screen was read again behind the form.
    await waitFor(() => expect(rxServerApi.listPatientPrescriptions).toHaveBeenCalled());
    expect(drawer()).toBe(opened);
    expect(lines()).toEqual(typed);
    expect(saveButton()).toBeEnabled();
    expect(notifyMock.warning).not.toHaveBeenCalled();
  });

  it.each([
    ['a new prescription', '/create', 'patient_prescription:create' as const],
    [
      'a draft open for editing',
      `/${TEST_PRESCRIPTION_ID}/edit`,
      'patient_prescription:update' as const,
    ],
  ])(
    'the prescribing right taken away with %s open: told in words, nothing to save with',
    async (_what, rest, right) => {
      const { opened } = await typeTwo(rest);
      await roleBecomes(without(right));
      expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(RIGHT_LOST);
      expect(drawer()).toBe(opened);
      expect(drawer()).toHaveTextContent('Azithral 500');
      expect(drawer()).toHaveTextContent('View only');
      expect(saveButton()).toBeNull();
    },
  );

  it('a right given keeps the form open', async () => {
    const { opened, typed } = await typeTwo('/create');
    await roleBecomes([...ROLE, 'api-key:manage']);
    expect(drawer()).toBe(opened);
    expect(lines()).toEqual(typed);
  });

  it('a patient the member may no longer read leaves the screen, form and all', async () => {
    await typeTwo('/create');
    vi.mocked(fetchPatientFile).mockRejectedValue(
      new HttpError('Forbidden', 403, '/x', 'GET', {
        error: { reason: 'missing_permission' },
      }),
    );
    await roleBecomes(without('offering:export'));
    await waitFor(() => expect(screen.queryByTestId('rx-drawer')).toBeNull());
    expect(screen.queryByText('Priya Shah')).toBeNull();
  });

  it.each([
    [
      'failing',
      () => Promise.reject(new HttpError('Server error', 500, '/x', 'GET')),
      30,
    ],
    ['never answered', () => new Promise<never>(() => undefined), 10_500],
  ])(
    'a re-read %s: the patient’s data leaves the screen, the typed lines stay',
    async (_how, answer, wait) => {
      const { opened, typed } = await typeTwo('/create');
      expect(screen.getByTestId('patient-section-prescriptions')).toBeVisible();
      vi.mocked(fetchPatientFile).mockImplementation(answer);
      rxServerApi.listPatientPrescriptions.mockImplementationOnce(answer);
      vi.useFakeTimers({ shouldAdvanceTime: true });
      act(() => {
        queryClient.setQueryData(
          meContextQueryKey,
          contextOf(without('offering:export')),
        );
      });
      await act(() => vi.advanceTimersByTimeAsync(wait));
      expect(screen.getByTestId('patient-section-prescriptions')).not.toBeVisible();
      expect(drawer()).toBe(opened);
      expect(lines()).toEqual(typed);
    },
    15_000,
  );
});

describe('a role changed while allergies are written in the prescription (bugs 45, 69)', () => {
  const box = () => screen.queryByTestId('rx-sidekick-allergy-input');
  const save = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(saveButton() as HTMLElement);
  const allergic = (allergies: string[] | null) =>
    patientFile({ patient: patientRecord({ allergies }) });

  it('the right to edit the patient taken away: the typed allergy stays, is said, and holds no save for ever', async () => {
    const { user, opened, typed } = await typeTwo('/create');
    await user.type(box() as HTMLElement, 'Penicillin');
    await roleBecomes(without('patient:update'));
    expect(drawer()).toBe(opened);
    expect(lines()).toEqual(typed);
    expect(box()).toHaveValue('Penicillin');
    expect(box()).toBeDisabled();

    await save(user);
    await waitFor(() =>
      expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(
        `Your role no longer lets you change allergies: ${fsi('Penicillin')} was not saved. Save again to go on without it.`,
        { id: 'rx-allergy-held' },
      ),
    );
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
    await save(user);
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
    expect(updateAllergies).not.toHaveBeenCalled();
  });

  it('allergies the member may no longer see leave the drawer, those just written too', async () => {
    vi.mocked(fetchPatientFile).mockResolvedValue(allergic(['Iodine']));
    const { user, opened, typed } = await typeTwo('/create');
    updateAllergies.mockResolvedValue({
      ...patientRecord({ allergies: ['Iodine', 'Latex'] }),
      updatedAt: '2026-12-29T10:00:00.000Z',
    });
    await user.type(box() as HTMLElement, 'Latex{Enter}');
    await waitFor(() =>
      expect(screen.getByTestId('rx-drawer-allergy-band')).toHaveTextContent('Latex'),
    );
    // The server hides them now; its clock on the file has not moved
    vi.mocked(fetchPatientFile).mockResolvedValue(allergic(null));
    await roleBecomes(without('patient:update', 'patient:clinical_record:read'));
    await waitFor(() =>
      expect(screen.queryByTestId('rx-drawer-allergy-band')).toBeNull(),
    );
    expect(document.body).not.toHaveTextContent(/Iodine|Latex/);
    expect(drawer()).toBe(opened);
    expect(lines()).toEqual(typed);
    await save(user);
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
  });

  it('the store’s compositions gone with their right: what they matched is not saved unsaid', async () => {
    vi.mocked(fetchPatientFile).mockResolvedValue(allergic(['Sulfa drugs']));
    rxWorld.medicines = [
      {
        id: 'med_septran0000000000000000',
        name: 'Septran DS',
        composition: 'Sulfamethoxazole 800 mg + Trimethoprim 160 mg',
        stock: 6,
      },
    ];
    const { user } = await typeTwo('/create');
    await user.type(
      await screen.findByTestId('rx-quick-line-input'),
      'septran bd{Enter}',
    );
    expect(await screen.findByTestId('rx-items-allergy')).toBeVisible();
    await roleBecomes(without('medicine:read'));
    await waitFor(() => expect(screen.queryByTestId('rx-items-allergy')).toBeNull());
    await save(user);
    await waitFor(() =>
      expect(notifyMock.warning).toHaveBeenCalledWith(
        expect.stringMatching(
          /^Not saved yet: what is in the medicines could not be checked/,
        ),
        { id: 'rx-allergy-held' },
      ),
    );
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
  });

  /** "Penicillin" on its way to the patient, over an Amoxycillin line; the write answers when told. */
  async function writePenicillin() {
    const answer = Promise.withResolvers<ReturnType<typeof patientRecord>>();
    updateAllergies.mockReturnValue(answer.promise);
    const { user } = await typeTwo('/create');
    await user.type(
      screen.getByTestId('rx-quick-line-input'),
      'Amoxycillin 500 bd{Enter}',
    );
    await user.type(box() as HTMLElement, 'Penicillin{Enter}');
    await waitFor(() => expect(updateAllergies).toHaveBeenCalledTimes(1));
    await roleBecomes(without('patient:update'));
    await save(user);
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
    // Whatever the role is now, the save waits for what is already on its way
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
    return { user, answer };
  }

  it('an allergy still on its way when the right goes is waited for: it holds the medicine it matches', async () => {
    const { answer } = await writePenicillin();
    await act(async () =>
      answer.resolve({
        ...patientRecord({ allergies: ['Penicillin'] }),
        updatedAt: '2026-12-29T10:00:00.000Z',
      }),
    );
    await waitFor(() =>
      expect(notifyMock.warning).toHaveBeenCalledWith(
        expect.stringContaining('Amoxycillin 500'),
        { id: 'rx-allergy-held' },
      ),
    );
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
  });

  it('refused late, it is back in the box and said, before a save goes without it', async () => {
    const { user, answer } = await writePenicillin();
    await act(async () =>
      answer.reject(
        new HttpError('Forbidden', 403, '/x', 'PATCH', {
          error: { reason: 'missing_permission' },
        }),
      ),
    );
    await waitFor(() =>
      expect(notifyMock.warning).toHaveBeenCalledExactlyOnceWith(
        `Your role no longer lets you change allergies: ${fsi('Penicillin')} was not saved. Save again to go on without it.`,
        { id: 'rx-allergy-held' },
      ),
    );
    expect(box()).toHaveValue('Penicillin');
    expect(rxServerApi.createPrescription).not.toHaveBeenCalled();
    await save(user);
    await waitFor(() => expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(1));
  });

  it.each([
    ['saves what matches nothing', 'Iodine', true],
    ['still holds what its composition matches', 'Sulfa drugs', false],
  ])(
    'the medicines never read again after a role change: the save %s',
    async (_what, allergy, isSaved) => {
      vi.mocked(fetchPatientFile).mockResolvedValue(allergic([allergy]));
      rxWorld.medicines = [
        {
          id: 'med_septran0000000000000000',
          name: 'Septran DS',
          composition: 'Sulfamethoxazole 800 mg + Trimethoprim 160 mg',
          stock: 6,
        },
      ];
      const { user } = await typeTwo('/create');
      await user.type(screen.getByTestId('rx-quick-line-input'), 'septran bd{Enter}');
      for (const read of [
        rxServerApi.listRxMedicines,
        rxServerApi.listPatientPrescriptions,
      ]) {
        const answers = read.getMockImplementation();
        read.mockImplementation(() => new Promise<never>(() => undefined));
        onTestFinished(() => {
          if (answers) read.mockImplementation(answers as never);
        });
      }
      vi.useFakeTimers({ shouldAdvanceTime: true });
      act(() => {
        queryClient.setQueryData(
          meContextQueryKey,
          contextOf(without('offering:export')),
        );
      });
      // Past the deadline what was read under the old role is gone
      await act(() => vi.advanceTimersByTimeAsync(10_500));
      act(() => saveButton()?.click());
      await act(() => vi.advanceTimersByTimeAsync(3_500));
      expect(notifyMock.info).not.toHaveBeenCalled();
      expect(rxServerApi.createPrescription).toHaveBeenCalledTimes(isSaved ? 1 : 0);
      if (!isSaved) {
        expect(notifyMock.warning).toHaveBeenCalledWith(
          expect.stringContaining('Septran DS'),
          { id: 'rx-allergy-held' },
        );
      }
    },
    15_000,
  );
});
