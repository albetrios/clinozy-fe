import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchPersonAppointments } from '@/shared/api/app/appointments-api.ts';
import * as branchesApi from '@/shared/api/app/branches-api.ts';
import type { ClinicalNote } from '@/shared/api/app/clinical-notes-contracts.ts';
import * as directoryApi from '@/shared/api/app/directory-api.ts';
import { fetchPatientFile } from '@/shared/api/app/patient-file-api.ts';
import * as preferencesApi from '@/shared/api/app/preferences-api.ts';
import {
  fetchOpenVisit,
  fetchVisit,
  fetchVisitCheckNotes,
  recordVisitCheck,
  removeVisitCheck,
  setVisitPaused,
  startVisit,
  visitQueryKeys,
  type WalkInPlace,
} from '@/shared/api/app/visits-api.ts';
import type { VisitRecord } from '@/shared/api/app/visits-contracts.ts';
import { BranchChoiceSlot } from '@/shared/components/BranchChoiceDialog/index.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useMyMembershipId } from '@/shared/hooks/useMyMembership/index.ts';
import { notify } from '@/shared/notify/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { signInTestMember } from '@/tests/utils/app-shell-doubles.ts';
import {
  APPOINTMENT_NOW,
  APPOINTMENT_TODAY,
  APPOINTMENT_TOMORROW,
  appointmentRow,
  DOCTOR_ARJUN,
  DOCTOR_NISHA,
  teamDoctor,
  TEST_BRANCH_ID,
} from '@/tests/utils/appointment-doubles.ts';
import {
  patientFile,
  patientRecord,
  TEST_CONTACT_ID,
  TEST_PATIENT_ID,
} from '@/tests/utils/patient-doubles.ts';

import {
  useOpenVisit,
  useSetVisitCheck,
  useSetVisitPaused,
  useStartVisit,
  useVisitChecks,
} from './useVisits.ts';

/** The walk-ins the mocked `startVisit` booked: their branch, doctor and key. */
const walkIns = vi.hoisted(() => [] as WalkInPlace[]);

vi.mock('@/shared/notify/index.ts', () => ({
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn(), undo: vi.fn() },
}));
vi.mock('@/shared/api/app/appointments-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPersonAppointments: vi.fn(async () => []),
}));
vi.mock('@/shared/api/app/patient-file-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchPatientFile: vi.fn(),
}));
vi.mock('@/shared/api/app/visits-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchOpenVisit: vi.fn(),
  fetchVisit: vi.fn(),
  fetchVisitCheckNotes: vi.fn(),
  recordVisitCheck: vi.fn(),
  removeVisitCheck: vi.fn(async () => undefined),
  setVisitPaused: vi.fn(),
  // No open visit and no booking today: asks for the walk-in's place and books it.
  startVisit: vi.fn(async ({ walkIn }: { walkIn: () => Promise<WalkInPlace | null> }) => {
    const place = await walkIn();
    if (!place) return 'cancelled';
    walkIns.push(place);
    return 'walk_in';
  }),
}));
/** The last walk-in booked. */
const lastWalkIn = () => walkIns.at(-1);
/** `startVisit` refused after the walk-in's place was found (the server said no, or offline). */
const refusedAfterWalkIn = (error: unknown) =>
  vi.mocked(startVisit).mockImplementationOnce(async ({ walkIn }) => {
    const place = await walkIn();
    if (place) walkIns.push(place);
    throw error;
  });
const membership = vi.hoisted(() => ({ id: null as string | null }));
vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(async () => membership.id),
}));

const APPOINTMENT_ID = 'appt_priya000000000000000';

/** The patient's home branch is Main (`TEST_BRANCH_ID`); North is another one. */
const NORTH_ID = 'brn_north000000000000000';
const DOCTOR_DEV_ID = 'mem_dev00000000000000000';
const branchOption = (
  id: string,
  overrides: Partial<branchesApi.BranchOption> = {},
): branchesApi.BranchOption => ({
  id,
  name: id,
  tone: 'sage',
  isMain: id === TEST_BRANCH_ID,
  opensAt: '09:00',
  closesAt: '20:00',
  workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
  reviewLink: null,
  defaultDoctorId: null,
  ...overrides,
});
const MAIN = branchOption(TEST_BRANCH_ID);
const NORTH = branchOption(NORTH_ID);
const DOCTOR_ROLE_ID = 'rol_doctor00000000000000';
const ACCOUNTANT_ROLE_ID = 'rol_accountant0000000000';
const ROLES: directoryApi.DirectoryRole[] = [
  {
    id: DOCTOR_ROLE_ID,
    name: 'Doctor',
    tone: 'sky',
    isSystem: true,
    isLocked: false,
    preset: 'doctor',
  },
  {
    id: ACCOUNTANT_ROLE_ID,
    name: 'Accountant',
    tone: 'stone',
    isSystem: true,
    isLocked: false,
    preset: 'accountant',
  },
];
/** The team by name: the accountant first, then the doctors — all at Main. */
const ACCOUNTANT = teamDoctor({
  id: 'mem_accountant0000000000',
  name: 'Aarti Accountant',
  roleIds: [ACCOUNTANT_ROLE_ID],
});
/** Dr. Dev — a doctor at Main (Main's default doctor in some tests). */
const DOCTOR_DEV = teamDoctor({
  id: DOCTOR_DEV_ID,
  name: 'Dev Mehta',
  roleIds: [DOCTOR_ROLE_ID],
});
/** Dr. Zoya — the one doctor who works at North. */
const DOCTOR_ZOYA = teamDoctor({
  id: 'mem_zoya0000000000000000',
  name: 'Zoya Khan',
  roleIds: [DOCTOR_ROLE_ID],
  branchIds: [NORTH_ID],
});
const TEAM = [
  ACCOUNTANT,
  { ...DOCTOR_ARJUN, roleIds: [DOCTOR_ROLE_ID] },
  DOCTOR_DEV,
  { ...DOCTOR_NISHA, roleIds: [DOCTOR_ROLE_ID] },
  DOCTOR_ZOYA,
];
const team = vi.spyOn(directoryApi, 'fetchTeamDirectory');
const roles = vi.spyOn(directoryApi, 'fetchRoleDirectory');
const memberBranches = vi.spyOn(branchesApi, 'fetchActiveBranches');
const savedPreferences = vi.spyOn(preferencesApi, 'fetchMyPreferences');
/** The member works at these branches and picked these in the header. */
function memberAt(branches: branchesApi.BranchOption[], branchFilter: string[] = []) {
  memberBranches.mockResolvedValue(branches);
  savedPreferences.mockResolvedValue({
    ...preferencesApi.DEFAULT_APP_PREFERENCES,
    branchFilter,
  });
}

/** Priya's visit, checked in and with the doctor. */
const VISIT: VisitRecord = {
  appointmentId: APPOINTMENT_ID,
  booking: appointmentRow({
    id: APPOINTMENT_ID,
    contactId: TEST_CONTACT_ID,
    patientId: TEST_PATIENT_ID,
    status: 'checked_in',
  }),
  stage: 'with_doctor',
  stageAt: '2026-10-03T03:35:00.000Z',
  pausedAt: null,
};

/** A safety-check note at the visit. */
const checkNote = (id: string, text: string): ClinicalNote => ({
  id,
  patientId: TEST_PATIENT_ID,
  kind: 'safety_check',
  text,
  appointmentId: APPOINTMENT_ID,
  diagnosisId: null,
  addedAt: '2026-10-03T05:00:00.000Z',
});

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  signInTestMember();
  useOrganizationStore
    .getState()
    .setPermissions(['organization:read', 'appointment:read']);
  // The signed-in member is the accountant unless a test says otherwise.
  membership.id = ACCOUNTANT.id;
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  vi.mocked(fetchPatientFile).mockResolvedValue(patientFile());
  vi.mocked(fetchOpenVisit).mockResolvedValue(VISIT);
  vi.mocked(notify.error).mockClear();
  vi.mocked(notify.info).mockClear();
  vi.mocked(fetchPersonAppointments).mockClear();
  team.mockClear();
  memberBranches.mockClear();
  memberAt([MAIN]);
  team.mockResolvedValue(TEAM);
  roles.mockResolvedValue(ROLES);
});
afterEach(() => {
  vi.useRealTimers();
  client.clear();
  vi.mocked(startVisit).mockClear();
  walkIns.length = 0;
  vi.mocked(fetchOpenVisit).mockReset();
  vi.mocked(fetchVisit).mockReset();
  vi.mocked(fetchVisitCheckNotes).mockReset();
  vi.mocked(recordVisitCheck).mockReset();
  vi.mocked(removeVisitCheck).mockClear();
  vi.mocked(setVisitPaused).mockReset();
});

describe('useOpenVisit', () => {
  it('reads the open visit of the file’s person, once the file has answered', async () => {
    const { result } = renderHook(() => useOpenVisit(TEST_PATIENT_ID), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(VISIT));
    expect(fetchPatientFile).toHaveBeenCalledWith(TEST_PATIENT_ID, expect.any(Object));
    expect(fetchOpenVisit).toHaveBeenCalledWith(TEST_CONTACT_ID);
  });

  it('asks nothing for a member who can’t read the bookings — no open visit', async () => {
    act(() => useOrganizationStore.getState().setPermissions(['organization:read']));
    const { result } = renderHook(() => useOpenVisit(TEST_PATIENT_ID), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
    expect(fetchOpenVisit).not.toHaveBeenCalled();
  });

  it('reads the visit the link names — the second of two — never the day’s first (bug 187)', async () => {
    const PEEL_ID = 'appt_priyapeel000000000000';
    const peel: VisitRecord = { ...VISIT, appointmentId: PEEL_ID, stage: 'treatment' };
    vi.mocked(fetchVisit).mockResolvedValue(peel);
    const { result } = renderHook(() => useOpenVisit(TEST_PATIENT_ID, PEEL_ID), {
      wrapper,
    });
    await waitFor(() => expect(result.current.data).toEqual(peel));
    expect(fetchVisit).toHaveBeenCalledWith({
      appointmentId: PEEL_ID,
      contactId: TEST_CONTACT_ID,
    });
    expect(fetchOpenVisit).not.toHaveBeenCalled();
  });

  it('answers none for a named visit that is not open — no fallback to another', async () => {
    vi.mocked(fetchVisit).mockResolvedValue(null);
    const { result } = renderHook(
      () => useOpenVisit(TEST_PATIENT_ID, 'appt_closed000000000000000'),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
    expect(fetchOpenVisit).not.toHaveBeenCalled();
  });

  it('reads a named visit again when a booking write refreshes the visits (stage, complete)', async () => {
    const PEEL_ID = 'appt_priyapeel000000000000';
    vi.mocked(fetchVisit).mockResolvedValue({ ...VISIT, appointmentId: PEEL_ID });
    const { result } = renderHook(() => useOpenVisit(TEST_PATIENT_ID, PEEL_ID), {
      wrapper,
    });
    await waitFor(() => expect(result.current.data?.appointmentId).toBe(PEEL_ID));
    vi.mocked(fetchVisit).mockResolvedValue(null);
    await act(() => client.invalidateQueries({ queryKey: visitQueryKeys.all }));
    await waitFor(() => expect(result.current.data).toBeNull());
    expect(fetchVisit).toHaveBeenCalledTimes(2);
  });

  it('is idle without a patient, and without an organization', async () => {
    const none = renderHook(() => useOpenVisit(''), { wrapper });
    expect(none.result.current.fetchStatus).toBe('idle');
    act(() => useOrganizationStore.getState().clearOrganization());
    const signedOut = renderHook(() => useOpenVisit(TEST_PATIENT_ID), { wrapper });
    expect(signedOut.result.current.fetchStatus).toBe('idle');
    expect(fetchOpenVisit).not.toHaveBeenCalled();
  });
});

describe('useStartVisit', () => {
  it('starts the visit of the file’s person at the home branch, with the doctor given', async () => {
    const { result } = renderHook(() => useStartVisit(), { wrapper });
    await act(() =>
      result.current.mutateAsync({
        patientId: TEST_PATIENT_ID,
        doctorId: DOCTOR_ARJUN.id,
      }),
    );
    expect(startVisit).toHaveBeenCalledWith({
      contactId: TEST_CONTACT_ID,
      walkIn: expect.any(Function),
      idempotencyKey: expect.any(String),
    });
    expect(lastWalkIn()).toEqual({
      branchId: TEST_BRANCH_ID,
      doctorId: DOCTOR_ARJUN.id,
      idempotencyKey: expect.stringContaining(`:${TEST_BRANCH_ID}:${DOCTOR_ARJUN.id}`),
    });
  });

  it('falls back to the patient’s usual doctor, then the signed-in member who is a doctor', async () => {
    vi.mocked(fetchPatientFile).mockResolvedValue(
      patientFile({ patient: patientRecord({ doctorId: DOCTOR_NISHA.id }) }),
    );
    const usual = renderHook(() => useStartVisit(), { wrapper });
    await act(() => usual.result.current.mutateAsync({ patientId: TEST_PATIENT_ID }));
    expect(lastWalkIn()).toMatchObject({ doctorId: DOCTOR_NISHA.id });

    client.clear();
    vi.mocked(fetchPatientFile).mockResolvedValue(patientFile());
    membership.id = 'mem_me000000000000000000';
    team.mockResolvedValue([
      ...TEAM,
      teamDoctor({ id: 'mem_me000000000000000000', roleIds: [DOCTOR_ROLE_ID] }),
    ]);
    const mine = renderHook(() => ({ start: useStartVisit(), me: useMyMembershipId() }), {
      wrapper,
    });
    await waitFor(() => expect(mine.result.current.me).toBe('mem_me000000000000000000'));
    await act(() =>
      mine.result.current.start.mutateAsync({ patientId: TEST_PATIENT_ID }),
    );
    expect(lastWalkIn()).toMatchObject({ doctorId: 'mem_me000000000000000000' });
  });

  it('starts nothing for a member with no membership to book with, and says so', async () => {
    membership.id = null;
    const { result } = renderHook(
      () => ({ start: useStartVisit(), me: useMyMembershipId() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.me).toBeNull());
    await act(async () => {
      await result.current.start
        .mutateAsync({ patientId: TEST_PATIENT_ID })
        .catch(() => undefined);
    });
    expect(startVisit).not.toHaveBeenCalled();
    expect(notify.error).toHaveBeenCalledWith(
      'You do not have permission to perform this action.',
    );
  });

  describe('the walk-in’s branch (bug 162)', () => {
    const branchSent = async () => {
      const { result } = renderHook(() => useStartVisit(), { wrapper });
      // The header's choice is read as the board reads it: wait for it to load.
      await waitFor(() => expect(client.isFetching()).toBe(0));
      await act(() =>
        result.current.mutateAsync({
          patientId: TEST_PATIENT_ID,
          doctorId: DOCTOR_ARJUN.id,
        }),
      );
      return lastWalkIn()?.branchId;
    };

    it('a member of North only starts a Main patient’s walk-in at North', async () => {
      memberAt([NORTH]);
      expect(await branchSent()).toBe(NORTH_ID);
    });

    it('a member of both with North picked in the header starts it at North', async () => {
      memberAt([MAIN, NORTH], [NORTH_ID]);
      expect(await branchSent()).toBe(NORTH_ID);
    });

    it('the clinic’s one open branch, whatever the header says', async () => {
      memberAt([NORTH], [NORTH_ID]);
      expect(await branchSent()).toBe(NORTH_ID);
    });

    it('never guesses an unclear branch: with no chooser on screen, nothing is booked', async () => {
      memberAt([MAIN, NORTH], []);
      const { result } = renderHook(() => useStartVisit(), { wrapper });
      await act(async () => {
        await result.current
          .mutateAsync({ patientId: TEST_PATIENT_ID, doctorId: DOCTOR_ARJUN.id })
          .catch(() => undefined);
      });
      expect(walkIns).toHaveLength(0);
    });

    it('starts nothing, and says why, for a member with no open branch', async () => {
      memberAt([]);
      const { result } = renderHook(() => useStartVisit(), { wrapper });
      await act(async () => {
        await result.current
          .mutateAsync({ patientId: TEST_PATIENT_ID, doctorId: DOCTOR_ARJUN.id })
          .catch(() => undefined);
      });
      expect(walkIns).toHaveLength(0);
      expect(notify.error).toHaveBeenCalledWith('No open branch to book at');
    });
  });

  describe('the walk-in’s doctor (bug 156)', () => {
    it('is the branch’s default doctor when the patient has no usual doctor', async () => {
      memberAt([branchOption(TEST_BRANCH_ID, { defaultDoctorId: DOCTOR_DEV_ID })]);
      const { result } = renderHook(() => useStartVisit(), { wrapper });
      await act(() => result.current.mutateAsync({ patientId: TEST_PATIENT_ID }));
      expect(lastWalkIn()).toMatchObject({ doctorId: DOCTOR_DEV_ID });
    });

    it('is the default doctor of the branch the walk-in is at, not the home branch’s', async () => {
      memberAt(
        [
          branchOption(TEST_BRANCH_ID, { defaultDoctorId: DOCTOR_DEV_ID }),
          branchOption(NORTH_ID, { defaultDoctorId: DOCTOR_ZOYA.id }),
        ],
        [NORTH_ID],
      );
      const { result } = renderHook(() => useStartVisit(), { wrapper });
      await waitFor(() => expect(client.isFetching()).toBe(0));
      await act(() => result.current.mutateAsync({ patientId: TEST_PATIENT_ID }));
      expect(lastWalkIn()).toMatchObject({
        branchId: NORTH_ID,
        doctorId: DOCTOR_ZOYA.id,
      });
    });

    it('keeps the patient’s usual doctor over the branch’s default', async () => {
      vi.mocked(fetchPatientFile).mockResolvedValue(
        patientFile({ patient: patientRecord({ doctorId: DOCTOR_NISHA.id }) }),
      );
      memberAt([branchOption(TEST_BRANCH_ID, { defaultDoctorId: DOCTOR_DEV_ID })]);
      const { result } = renderHook(() => useStartVisit(), { wrapper });
      await act(() => result.current.mutateAsync({ patientId: TEST_PATIENT_ID }));
      expect(lastWalkIn()).toMatchObject({ doctorId: DOCTOR_NISHA.id });
    });

    it('never the first of the team when that is the accountant: a doctor at the branch', async () => {
      // No usual doctor, no branch default; the signed-in accountant is first of the team by name.
      const { result } = renderHook(() => useStartVisit(), { wrapper });
      await act(() => result.current.mutateAsync({ patientId: TEST_PATIENT_ID }));
      expect(lastWalkIn()).toMatchObject({ doctorId: DOCTOR_ARJUN.id });
    });

    it('skips a usual doctor who has left the team', async () => {
      vi.mocked(fetchPatientFile).mockResolvedValue(
        patientFile({ patient: patientRecord({ doctorId: 'mem_left0000000000000000' }) }),
      );
      const { result } = renderHook(() => useStartVisit(), { wrapper });
      await act(() => result.current.mutateAsync({ patientId: TEST_PATIENT_ID }));
      expect(lastWalkIn()).toMatchObject({ doctorId: DOCTOR_ARJUN.id });
    });

    it('starts nothing, and says why, when nobody can be the doctor', async () => {
      team.mockResolvedValue([ACCOUNTANT]);
      const { result } = renderHook(() => useStartVisit(), { wrapper });
      await act(async () => {
        await result.current
          .mutateAsync({ patientId: TEST_PATIENT_ID })
          .catch(() => undefined);
      });
      expect(walkIns).toHaveLength(0);
      expect(notify.error).toHaveBeenCalledWith(
        'No doctor works at this branch yet · add one in Settings › Branches',
      );
    });
  });

  describe('only a doctor who works at the walk-in’s branch (review of bug 162)', () => {
    /** The walk-in is at North: the member works there only. */
    const startAtNorth = async (north = branchOption(NORTH_ID)) => {
      memberAt([north]);
      const { result } = renderHook(() => useStartVisit(), { wrapper });
      await act(() => result.current.mutateAsync({ patientId: TEST_PATIENT_ID }));
      return lastWalkIn();
    };

    it('skips a usual doctor who works at another branch', async () => {
      vi.mocked(fetchPatientFile).mockResolvedValue(
        patientFile({ patient: patientRecord({ doctorId: DOCTOR_NISHA.id }) }),
      );
      expect(await startAtNorth()).toMatchObject({
        branchId: NORTH_ID,
        doctorId: DOCTOR_ZOYA.id,
      });
    });

    it('skips a default doctor who left, or who works at another branch', async () => {
      const left = await startAtNorth(
        branchOption(NORTH_ID, { defaultDoctorId: 'mem_left0000000000000000' }),
      );
      expect(left?.doctorId).toBe(DOCTOR_ZOYA.id);
      client.clear();
      const elsewhere = await startAtNorth(
        branchOption(NORTH_ID, { defaultDoctorId: DOCTOR_DEV_ID }),
      );
      expect(elsewhere?.doctorId).toBe(DOCTOR_ZOYA.id);
    });

    it('skips the signed-in doctor when they work at another branch', async () => {
      membership.id = DOCTOR_DEV_ID;
      expect((await startAtNorth())?.doctorId).toBe(DOCTOR_ZOYA.id);
    });

    it('takes an owner-doctor at any branch, as the server does', async () => {
      const ownerRole = {
        ...ROLES[0]!,
        id: 'rol_owner000000000000000',
        preset: 'owner' as const,
      };
      roles.mockResolvedValue([...ROLES, ownerRole]);
      team.mockResolvedValue([
        ACCOUNTANT,
        teamDoctor({
          id: 'mem_owner000000000000000',
          roleIds: [ownerRole.id],
          branchIds: [],
        }),
      ]);
      expect((await startAtNorth())?.doctorId).toBe('mem_owner000000000000000');
    });

    it('says in plain words when no doctor works at the branch, and starts nothing', async () => {
      team.mockResolvedValue(TEAM.filter((member) => member.id !== DOCTOR_ZOYA.id));
      memberAt([NORTH]);
      const { result } = renderHook(() => useStartVisit(), { wrapper });
      await act(async () => {
        await result.current
          .mutateAsync({ patientId: TEST_PATIENT_ID })
          .catch(() => undefined);
      });
      expect(walkIns).toHaveLength(0);
      expect(notify.error).toHaveBeenCalledWith(
        'No doctor works at this branch yet · add one in Settings › Branches',
      );
    });
  });

  it('a click before the header’s pick has loaded still starts at the picked branch', async () => {
    memberAt([MAIN, NORTH], [NORTH_ID]);
    let answer: () => void = () => {};
    savedPreferences.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () =>
            resolve({
              ...preferencesApi.DEFAULT_APP_PREFERENCES,
              branchFilter: [NORTH_ID],
            });
        }),
    );
    const { result } = renderHook(() => useStartVisit(), { wrapper });
    let started: Promise<unknown> = Promise.resolve();
    act(() => {
      started = result.current.mutateAsync({ patientId: TEST_PATIENT_ID });
    });
    // The click waits for the header's pick: nothing is sent until it is known.
    await waitFor(() => expect(savedPreferences).toHaveBeenCalled());
    expect(walkIns).toHaveLength(0);
    await act(async () => {
      answer();
      await started;
    });
    expect(lastWalkIn()?.branchId).toBe(NORTH_ID);
  });

  it('keys the write to its branch and doctor: a true retry keeps the key, a new body gets a new one', async () => {
    memberAt([MAIN, NORTH], [TEST_BRANCH_ID]);
    const { result } = renderHook(() => useStartVisit(), { wrapper });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    refusedAfterWalkIn(new Error('offline'));
    const vars = { patientId: TEST_PATIENT_ID };
    await act(async () => {
      await result.current.mutateAsync(vars).catch(() => undefined);
    });
    await act(() => result.current.mutateAsync(vars));
    const [first, retry] = walkIns;
    expect(first?.idempotencyKey).toContain(`:${TEST_BRANCH_ID}:`);
    expect(first?.idempotencyKey).toContain(first?.doctorId ?? 'none');
    expect(retry?.idempotencyKey).toBe(first?.idempotencyKey);
    // The check-in's key is the action's own, the walk-in's names its body on top of it.
    const checkInKey = vi.mocked(startVisit).mock.calls[0]?.[0].idempotencyKey ?? '';
    expect(first?.idempotencyKey).toBe(
      `${checkInKey}:${TEST_BRANCH_ID}:${first?.doctorId}`,
    );

    // The header now picks North: the same click is a different walk-in, with its own key.
    refusedAfterWalkIn(new Error('offline'));
    memberAt([MAIN, NORTH], [NORTH_ID]);
    await act(() => client.invalidateQueries());
    await waitFor(() => expect(client.isFetching()).toBe(0));
    await act(async () => {
      await result.current.mutateAsync(vars).catch(() => undefined);
    });
    const moved = lastWalkIn();
    expect(moved?.branchId).toBe(NORTH_ID);
    expect(moved?.idempotencyKey).not.toBe(first?.idempotencyKey);
  });

  it('a double click starts one visit', async () => {
    let land: (outcome: 'walk_in') => void = () => {};
    vi.mocked(startVisit).mockImplementationOnce(
      () => new Promise((resolve) => (land = resolve)),
    );
    const { result } = renderHook(() => useStartVisit(), { wrapper });
    const vars = { patientId: TEST_PATIENT_ID, doctorId: DOCTOR_ARJUN.id };
    let both: Promise<unknown> = Promise.resolve();
    act(() => {
      both = Promise.all([
        result.current.mutateAsync(vars),
        result.current.mutateAsync(vars),
      ]);
    });
    await waitFor(() => expect(startVisit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.isPending).toBe(true));
    await act(async () => {
      land('walk_in');
      await both;
    });
    expect(startVisit).toHaveBeenCalledTimes(1);
  });

  it('shows the server’s own words when it refuses, never a field name', async () => {
    vi.mocked(startVisit).mockRejectedValueOnce(
      new HttpError('HTTP 400', 400, '/api/v1/app/appointments', 'POST', {
        error: {
          detail: 'This is not one of your branches. Pick another one.',
          errors: [
            {
              field: 'branch_id',
              message: 'This is not one of your branches. Pick another one.',
            },
          ],
        },
      }),
    );
    const { result } = renderHook(() => useStartVisit(), { wrapper });
    await act(async () => {
      await result.current
        .mutateAsync({ patientId: TEST_PATIENT_ID, doctorId: DOCTOR_ARJUN.id })
        .catch(() => undefined);
    });
    expect(notify.error).toHaveBeenCalledWith(
      'This is not one of your branches. Pick another one.',
    );
  });

  const LATER_ID = 'appt_later00000000000000';
  const start = { patientId: TEST_PATIENT_ID, doctorId: DOCTOR_ARJUN.id };
  /** "Today" is the appointment doubles' day, so their tomorrow is a later day. */
  const onTheDay = () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(APPOINTMENT_NOW);
  };

  it('after a walk-in, names the person’s later booking, with Open (clinozy-be D3, D20)', async () => {
    onTheDay();
    vi.mocked(startVisit).mockResolvedValueOnce('walk_in');
    vi.mocked(fetchPersonAppointments).mockResolvedValueOnce([
      appointmentRow({ date: APPOINTMENT_TODAY, status: 'checked_in' }),
      appointmentRow({
        id: LATER_ID,
        date: APPOINTMENT_TOMORROW,
        startTime: '11:00',
        status: 'scheduled',
      }),
    ]);
    const openBooking = vi.fn();
    const { result } = renderHook(() => useStartVisit({ openBooking }), { wrapper });
    await act(() => result.current.mutateAsync(start));
    expect(fetchPersonAppointments).toHaveBeenCalledWith(TEST_CONTACT_ID);
    expect(notify.info).toHaveBeenCalledWith(
      expect.stringMatching(/^Also booked · Tomorrow · \S/),
      { action: { label: 'Open', onClick: expect.any(Function) } },
    );
    vi.mocked(notify.info).mock.calls[0]?.[1]?.action?.onClick();
    expect(openBooking).toHaveBeenCalledWith(LATER_ID);
  });

  it('says nothing after a check-in, a walk-in with nothing later, or a failed read', async () => {
    onTheDay();
    const { result } = renderHook(() => useStartVisit({ openBooking: vi.fn() }), {
      wrapper,
    });
    vi.mocked(startVisit).mockResolvedValueOnce('checked_in');
    await act(() => result.current.mutateAsync(start));
    expect(fetchPersonAppointments).not.toHaveBeenCalled();

    vi.mocked(startVisit).mockResolvedValueOnce('walk_in');
    vi.mocked(fetchPersonAppointments).mockResolvedValueOnce([
      appointmentRow({ date: APPOINTMENT_TODAY, status: 'checked_in' }),
    ]);
    await act(() => result.current.mutateAsync(start));

    vi.mocked(startVisit).mockResolvedValueOnce('walk_in');
    vi.mocked(fetchPersonAppointments).mockRejectedValueOnce(new Error('offline'));
    await act(() => result.current.mutateAsync(start));
    expect(fetchPersonAppointments).toHaveBeenCalledTimes(2);
    expect(notify.info).not.toHaveBeenCalled();
  });
});

describe('useStartVisit — a booking of today, whatever the walk-in would need (review of bug 162)', () => {
  /** Today's booking is checked in: the mocked server never asks for a walk-in's place. */
  const checksInToday = () =>
    vi.mocked(startVisit).mockImplementationOnce(async () => 'checked_in');

  it('checks in today’s booking when no doctor could be found for a walk-in', async () => {
    team.mockResolvedValue([ACCOUNTANT]);
    checksInToday();
    const onStarted = vi.fn();
    const { result } = renderHook(() => useStartVisit(), { wrapper });
    act(() =>
      result.current.mutate({ patientId: TEST_PATIENT_ID }, { onSuccess: onStarted }),
    );
    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1));
    expect(startVisit).toHaveBeenCalledTimes(1);
    expect(notify.error).not.toHaveBeenCalled();
  });

  it('checks in today’s booking for a member with no open branch, and never reads the team', async () => {
    memberAt([]);
    checksInToday();
    const { result } = renderHook(() => useStartVisit(), { wrapper });
    await act(() => result.current.mutateAsync({ patientId: TEST_PATIENT_ID }));
    expect(startVisit).toHaveBeenCalledTimes(1);
    expect(notify.error).not.toHaveBeenCalled();
    expect(team).not.toHaveBeenCalled();
  });
});

describe('useStartVisit — a branch that is not clear is asked (bug 162)', () => {
  /** The hook on a screen that renders its branch choice, as the patient file does. */
  function renderStart(onStarted = vi.fn()) {
    const hook: { current: ReturnType<typeof useStartVisit> | null } = { current: null };
    function Screen() {
      hook.current = useStartVisit();
      return <BranchChoiceSlot />;
    }
    render(<Screen />, { wrapper });
    const click = () =>
      act(() =>
        hook.current?.mutate(
          { patientId: TEST_PATIENT_ID, doctorId: DOCTOR_ARJUN.id },
          { onSuccess: onStarted },
        ),
      );
    return { click, onStarted, hook };
  }

  it('asks between the branches the member works at when the header shows them all', async () => {
    memberAt([MAIN, NORTH], []);
    const user = userEvent.setup();
    const { click, onStarted } = renderStart();
    click();
    const dialog = await screen.findByTestId('branch-choice-dialog');
    expect(dialog).toHaveAccessibleName('Which branch is this visit at?');
    expect(walkIns).toHaveLength(0);
    // The patient's home branch is picked at the start, and marked.
    expect(screen.getByTestId(`branch-choice-option-${TEST_BRANCH_ID}`)).toBeChecked();
    expect(screen.getByText('Patient’s home branch')).toBeInTheDocument();
    // By keyboard: the arrow moves to North, Space picks it, Start visit here books it there.
    await user.click(screen.getByTestId(`branch-choice-option-${TEST_BRANCH_ID}`));
    await user.keyboard('{ArrowDown}[Space]');
    expect(screen.getByTestId(`branch-choice-option-${NORTH_ID}`)).toBeChecked();
    await user.click(screen.getByTestId('branch-choice-confirm'));
    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1));
    expect(lastWalkIn()?.branchId).toBe(NORTH_ID);
    expect(lastWalkIn()?.idempotencyKey).toContain(`:${NORTH_ID}:${DOCTOR_ARJUN.id}`);
  });

  it('asks between the branches picked in the header when they are several', async () => {
    const south = branchOption('brn_south000000000000000', { name: 'South' });
    memberAt([MAIN, NORTH, south], [NORTH_ID, south.id]);
    const user = userEvent.setup();
    const { click, onStarted } = renderStart();
    click();
    await screen.findByTestId('branch-choice-dialog');
    expect(screen.queryByTestId(`branch-choice-option-${TEST_BRANCH_ID}`)).toBeNull();
    // Neither is the home branch: nothing is picked, and the action waits for a pick.
    expect(screen.getByTestId('branch-choice-confirm')).toBeDisabled();
    await user.click(screen.getByTestId(`branch-choice-option-${south.id}`));
    await user.click(screen.getByTestId('branch-choice-confirm'));
    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1));
    expect(lastWalkIn()?.branchId).toBe(south.id);
  });

  it('Esc or Cancel starts nothing, says nothing, and the flow does not open', async () => {
    memberAt([MAIN, NORTH], []);
    const user = userEvent.setup();
    const { click, onStarted, hook } = renderStart();
    click();
    await screen.findByTestId('branch-choice-dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('branch-choice-dialog')).toBeNull());
    await waitFor(() => expect(hook.current?.isPending).toBe(false));
    click();
    await screen.findByTestId('branch-choice-dialog');
    await user.click(screen.getByTestId('branch-choice-cancel'));
    await waitFor(() => expect(hook.current?.isPending).toBe(false));
    expect(walkIns).toHaveLength(0);
    expect(onStarted).not.toHaveBeenCalled();
    expect(notify.error).not.toHaveBeenCalled();
    expect(notify.info).not.toHaveBeenCalled();
  });

  it('a double click asks once and starts one visit', async () => {
    memberAt([MAIN, NORTH], []);
    const user = userEvent.setup();
    const { click, onStarted } = renderStart();
    click();
    click();
    await screen.findByTestId('branch-choice-dialog');
    expect(screen.getAllByTestId('branch-choice-dialog')).toHaveLength(1);
    await user.click(screen.getByTestId('branch-choice-confirm'));
    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(2));
    expect(walkIns).toHaveLength(1);
    expect(startVisit).toHaveBeenCalledTimes(1);
  });

  it('does not ask when the branch is clear: the one picked in the header', async () => {
    memberAt([MAIN, NORTH], [NORTH_ID]);
    const { click, onStarted } = renderStart();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    click();
    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('branch-choice-dialog')).toBeNull();
    expect(lastWalkIn()?.branchId).toBe(NORTH_ID);
  });
});

describe('useStartVisit — a doctor the server refuses (review of bug 162)', () => {
  const refusal = {
    doctorField: new HttpError('HTTP 422', 422, '/api/v1/app/appointments', 'POST', {
      error: {
        detail: 'Pick a doctor who works at this branch.',
        errors: [
          {
            field: 'doctor_membership_id',
            message: 'Pick a doctor who works at this branch.',
          },
        ],
      },
    }),
    notAtBranch: new HttpError('HTTP 400', 400, '/api/v1/app/appointments', 'POST', {
      error: {
        detail: 'This doctor does not work at this branch.',
        reason: 'doctor_not_at_branch',
      },
    }),
    otherField: new HttpError('HTTP 400', 400, '/api/v1/app/appointments', 'POST', {
      error: {
        detail: 'Pick another branch.',
        errors: [{ field: 'branch_id', message: 'Pick another branch.' }],
      },
    }),
  };

  it.each([
    ['a 422 on the doctor', refusal.doctorField],
    ['the reason doctor_not_at_branch', refusal.notAtBranch],
  ])('%s: the next try reads the team and the branches afresh', async (_name, error) => {
    const { result } = renderHook(() => useStartVisit(), { wrapper });
    refusedAfterWalkIn(error);
    await act(async () => {
      await result.current
        .mutateAsync({ patientId: TEST_PATIENT_ID })
        .catch(() => undefined);
    });
    // The server's own words are shown.
    expect(notify.error).toHaveBeenCalledWith(
      error.message === 'HTTP 422'
        ? 'Pick a doctor who works at this branch.'
        : 'This doctor does not work at this branch.',
    );
    const teamReads = team.mock.calls.length;
    const branchReads = memberBranches.mock.calls.length;
    await act(() => result.current.mutateAsync({ patientId: TEST_PATIENT_ID }));
    expect(team.mock.calls).toHaveLength(teamReads + 1);
    expect(memberBranches.mock.calls).toHaveLength(branchReads + 1);
  });

  it('keeps the team and the branches it read for any other refusal', async () => {
    const { result } = renderHook(() => useStartVisit(), { wrapper });
    refusedAfterWalkIn(refusal.otherField);
    await act(async () => {
      await result.current
        .mutateAsync({ patientId: TEST_PATIENT_ID })
        .catch(() => undefined);
    });
    const teamReads = team.mock.calls.length;
    await act(() => result.current.mutateAsync({ patientId: TEST_PATIENT_ID }));
    expect(team.mock.calls).toHaveLength(teamReads);
  });
});

describe('useSetVisitPaused', () => {
  it('pauses and resumes the visit', async () => {
    vi.mocked(setVisitPaused).mockResolvedValue(VISIT);
    const { result } = renderHook(() => useSetVisitPaused(), { wrapper });
    await act(() =>
      result.current.mutateAsync({ appointmentId: APPOINTMENT_ID, paused: true }),
    );
    expect(setVisitPaused).toHaveBeenCalledWith({
      appointmentId: APPOINTMENT_ID,
      paused: true,
      idempotencyKey: expect.any(String),
    });
  });
});

describe('the safety checks', () => {
  const target = { patientId: TEST_PATIENT_ID, appointmentId: APPOINTMENT_ID };

  it('reads the visit’s check notes — idle while not allowed or without a visit', async () => {
    vi.mocked(fetchVisitCheckNotes).mockResolvedValue([
      checkNote('pcn_consent', 'Consent signed'),
    ]);
    const { result } = renderHook(
      () => ({
        read: useVisitChecks(target),
        barred: useVisitChecks(target, { enabled: false }),
        none: useVisitChecks(null),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.read.data).toHaveLength(1));
    expect(fetchVisitCheckNotes).toHaveBeenCalledTimes(1);
    expect(result.current.barred.fetchStatus).toBe('idle');
    expect(result.current.none.fetchStatus).toBe('idle');
  });

  it('ticks a check at once — a note in flight — and keeps the server’s once it answers', async () => {
    const saved = checkNote('pcn_photos', 'Before photos taken');
    const pending: { answer?: (note: ClinicalNote) => void } = {};
    vi.mocked(fetchVisitCheckNotes).mockResolvedValueOnce([]);
    vi.mocked(recordVisitCheck).mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.answer = resolve;
        }),
    );
    const { result } = renderHook(
      () => ({ read: useVisitChecks(target), set: useSetVisitCheck(target) }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.read.data).toEqual([]));
    act(() => result.current.set.mutate({ check: 'photos', noteId: null }));
    await waitFor(() =>
      expect(result.current.read.data).toEqual([
        expect.objectContaining({ id: '', text: 'Before photos taken' }),
      ]),
    );
    vi.mocked(fetchVisitCheckNotes).mockResolvedValueOnce([saved]);
    await act(async () => pending.answer?.(saved));
    await waitFor(() => expect(result.current.read.data).toEqual([saved]));
    expect(recordVisitCheck).toHaveBeenCalledWith({
      ...target,
      check: 'photos',
      idempotencyKey: expect.any(String),
    });
  });

  it('unticks a check by removing its note, and puts it back if refused', async () => {
    const consent = checkNote('pcn_consent', 'Consent signed');
    vi.mocked(fetchVisitCheckNotes).mockResolvedValue([consent]);
    vi.mocked(removeVisitCheck).mockRejectedValueOnce(new Error('refused'));
    const { result } = renderHook(
      () => ({ read: useVisitChecks(target), set: useSetVisitCheck(target) }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.read.data).toEqual([consent]));
    await act(async () => {
      await result.current.set
        .mutateAsync({ check: 'consent', noteId: 'pcn_consent' })
        .catch(() => undefined);
    });
    expect(removeVisitCheck).toHaveBeenCalledWith({
      patientId: TEST_PATIENT_ID,
      noteId: 'pcn_consent',
    });
    await waitFor(() => expect(result.current.read.data).toEqual([consent]));
    await act(() =>
      result.current.set.mutateAsync({ check: 'consent', noteId: 'pcn_consent' }),
    );
    expect(removeVisitCheck).toHaveBeenCalledTimes(2);
  });
});
