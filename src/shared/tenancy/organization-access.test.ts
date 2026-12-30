import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryClient } from '@/core/http/queryClient.ts';
import { clearAccessToken, setAccessToken } from '@/shared/auth/token.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { useUIStore } from '@/shared/store/useUIStore/index.ts';

import type * as MeContextModule from './me-context.ts';
import {
  type MeContext,
  meContextQueryKey,
  type OrganizationSummary,
} from './me-context.ts';
import type * as MyOrganizationSummariesModule from './my-organization-summaries.ts';
import { myOrganizationsQueryKey } from './my-organization-summaries.ts';

const { fetchMeContextMock, fetchOrganizationsMock } = vi.hoisted(() => ({
  fetchMeContextMock: vi.fn(),
  fetchOrganizationsMock: vi.fn(),
}));
vi.mock('./me-context.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof MeContextModule>()),
  fetchMeContext: fetchMeContextMock,
}));
vi.mock('./my-organization-summaries.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof MyOrganizationSummariesModule>()),
  fetchMyOrganizationSummaries: fetchOrganizationsMock,
}));

const { switchInFlight } = vi.hoisted(() => ({
  switchInFlight: { to: null as string | null },
}));
vi.mock('./switch.ts', () => ({ switchInFlightTo: () => switchInFlight.to }));
const setSwitchInFlight = (to: string | null) => {
  switchInFlight.to = to;
};

import {
  resetOrganizationAccessFollowForTests,
  startOrganizationAccessFollow,
} from './organization-access.ts';
import { deriveOrgContext } from './organization-context.ts';
import { resolveOrganizationFromSubdomain } from './tenancy-service.ts';

const TS = '2026-01-01T00:00:00.000Z';
const CLINIC = 'org_clinicaaaaaaaaaaaaaaaa';
const OTHER_CLINIC = 'org_clinicbbbbbbbbbbbbbbbb';

function summary(id: string, slug: string): OrganizationSummary {
  return {
    id,
    name: slug,
    slug,
    type: 'TEAM',
    status: 'ACTIVE',
    logoUrl: null,
    createdAt: TS,
    updatedAt: TS,
  };
}

function contextWith(permissions: string[]): MeContext {
  return {
    user: {
      id: 'usr_ada',
      email: 'ada@acme.test',
      isEmailVerified: true,
      isMfaEnabled: false,
      firstName: 'Ada',
      lastName: null,
      avatarUrl: null,
      status: 'ACTIVE',
      createdAt: TS,
      updatedAt: TS,
    },
    activeOrganization: summary(CLINIC, 'acme'),
    myPermissions: permissions,
    globalRole: null,
    deploymentFlags: { personalOrganizations: false, teamOrganizations: true },
    personalOrganizationId: null,
  };
}

const PATIENTS = ['app', 'patients', CLINIC, 'list'];
const OTHER_PATIENTS = ['app', 'patients', OTHER_CLINIC, 'list'];
const BOTH_CLINICS = [summary(CLINIC, 'acme'), summary(OTHER_CLINIC, 'other')];

/** A read of the clinic that clinozy-be refuses with a 403 of this reason. */
function refusedRead(reason: string): void {
  void queryClient
    .fetchQuery({
      queryKey: ['app', 'patients', CLINIC, 'detail', 'pat_1'],
      queryFn: () =>
        Promise.reject(
          new HttpError('Forbidden', 403, '/api/v1/app/patients/pat_1', 'GET', {
            error: { reason },
          }),
        ),
    })
    .catch(() => undefined);
}

/*
 * E-3: a role downgraded or a membership ended elsewhere left this tab's permission set and its
 * cache as they were — patient files stayed on screen from cache after the member could no
 * longer open them.
 */
describe('startOrganizationAccessFollow', () => {
  const revalidate = vi.fn();
  let stop: () => void = () => undefined;

  beforeEach(() => {
    resetOrganizationAccessFollowForTests();
    setAccessToken('header.payload.signature');
    fetchMeContextMock.mockReset();
    fetchOrganizationsMock.mockReset();
    revalidate.mockReset();
    const signedIn = contextWith(['patient:read', 'patient:update']);
    queryClient.setQueryData(meContextQueryKey, signedIn);
    queryClient.setQueryData(myOrganizationsQueryKey, BOTH_CLINICS);
    deriveOrgContext(signedIn);
    queryClient.setQueryData(PATIENTS, ['a patient of the clinic']);
    queryClient.setQueryData(OTHER_PATIENTS, ['a patient of the other clinic']);
    stop = startOrganizationAccessFollow({ revalidate });
  });

  afterEach(() => {
    stop();
    clearAccessToken();
    queryClient.clear();
    useOrganizationStore.getState().clearOrganization();
  });

  it('a downgraded role: reads its access again, drops the clinic’s cache, re-runs the guards', async () => {
    fetchMeContextMock.mockResolvedValue(contextWith(['patient:read']));
    fetchOrganizationsMock.mockResolvedValue(BOTH_CLINICS);

    refusedRead('missing_permission');

    await vi.waitFor(() => expect(revalidate).toHaveBeenCalledOnce());
    expect(fetchMeContextMock).toHaveBeenCalledOnce();
    expect(fetchOrganizationsMock).toHaveBeenCalledOnce();
    expect(useOrganizationStore.getState().permissions).toEqual(['patient:read']);
    expect(queryClient.getQueryData(PATIENTS)).toBeUndefined();
    // Another clinic's cache was read under another membership: it stays.
    expect(queryClient.getQueryData(OTHER_PATIENTS)).toEqual([
      'a patient of the other clinic',
    ]);
  });

  it('a downgraded role is followed though the organization list could not be read', async () => {
    fetchMeContextMock.mockResolvedValue(contextWith(['patient:read']));
    fetchOrganizationsMock.mockRejectedValue(new Error('connection dropped'));

    refusedRead('missing_permission');

    await vi.waitFor(() => expect(revalidate).toHaveBeenCalledOnce());
    expect(queryClient.getQueryData(PATIENTS)).toBeUndefined();
  });

  it('an ended membership: me/context refused, the clinic gone from the list', async () => {
    fetchMeContextMock.mockRejectedValue(
      new HttpError('Not found', 404, '/api/v1/auth/me/context', 'GET'),
    );
    fetchOrganizationsMock.mockResolvedValue([summary(OTHER_CLINIC, 'other')]);

    refusedRead('not_a_member');

    await vi.waitFor(() => expect(revalidate).toHaveBeenCalledOnce());
    expect(queryClient.getQueryData(PATIENTS)).toBeUndefined();
    expect(
      queryClient.getQueryData<OrganizationSummary[]>(myOrganizationsQueryKey),
    ).toEqual([summary(OTHER_CLINIC, 'other')]);
  });

  // No room polls on a quiet screen, so no 403 comes: the minute's own read is the first sign.
  it('a clinic gone, told only by the read of me/context: the guards run, and it is not asked again', async () => {
    stop();
    vi.useFakeTimers();
    try {
      stop = startOrganizationAccessFollow({ revalidate });
      fetchMeContextMock.mockRejectedValue(
        new HttpError('Not found', 404, '/api/v1/auth/me/context', 'GET'),
      );
      fetchOrganizationsMock.mockResolvedValue([summary(OTHER_CLINIC, 'other')]);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(revalidate).toHaveBeenCalledOnce();
      const asked = fetchMeContextMock.mock.calls.length;
      await vi.advanceTimersByTimeAsync(180_000);
      expect(fetchMeContextMock).toHaveBeenCalledTimes(asked);
      expect(revalidate).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('an unanswered read of me/context questions nothing', async () => {
    stop();
    vi.useFakeTimers();
    try {
      stop = startOrganizationAccessFollow({ revalidate });
      fetchMeContextMock.mockRejectedValue(
        new HttpError('Network error', 0, '/api/v1/auth/me/context', 'GET'),
      );
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchOrganizationsMock).not.toHaveBeenCalled();
      expect(revalidate).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a permission the role never had: nothing dropped, no guard run, no second check soon after', async () => {
    fetchMeContextMock.mockResolvedValue(contextWith(['patient:read', 'patient:update']));
    fetchOrganizationsMock.mockResolvedValue(BOTH_CLINICS);

    refusedRead('missing_permission');
    await vi.waitFor(() => expect(fetchOrganizationsMock).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(fetchMeContextMock).toHaveBeenCalledOnce());
    refusedRead('missing_permission');
    await Promise.resolve();

    expect(revalidate).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(PATIENTS)).toEqual(['a patient of the clinic']);
    expect(fetchMeContextMock).toHaveBeenCalledOnce();
  });

  // A promotion brings no 403, so the new menu waited for a reload.
  describe('a role changed elsewhere, without a 403', () => {
    const PROMOTED = ['patient:read', 'patient:update', 'api-key:manage'];
    const permissions = () => [...useOrganizationStore.getState().permissions].sort();

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      setSwitchInFlight(null);
    });

    it('follows permissions gained: the store, the guards, and what is shown stays while read again', async () => {
      queryClient.setQueryData(meContextQueryKey, contextWith(PROMOTED));
      await vi.waitFor(() => expect(revalidate).toHaveBeenCalledOnce());
      expect(permissions()).toEqual([...PROMOTED].sort());
      expect(queryClient.getQueryData(PATIENTS)).toEqual(['a patient of the clinic']);
      expect(queryClient.getQueryState(PATIENTS)?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(OTHER_PATIENTS)?.isInvalidated).toBe(false);
    });

    it('follows a permission lost: what was read under it goes at once', async () => {
      const demoted = ['patient:read', 'api-key:manage'];
      queryClient.setQueryData(meContextQueryKey, contextWith(demoted));
      await vi.waitFor(() => expect(revalidate).toHaveBeenCalledOnce());
      expect(permissions()).toEqual([...demoted].sort());
      expect(queryClient.getQueryData(PATIENTS)).toBeUndefined();
      expect(queryClient.getQueryData(OTHER_PATIENTS)).toBeDefined();
    });

    it('leaves a View-as preview running, with the member’s own permissions moved under it', async () => {
      useUIStore.getState().setPreviewRole('Reception');
      queryClient.setQueryData(meContextQueryKey, contextWith(PROMOTED));
      await vi.waitFor(() => expect(revalidate).toHaveBeenCalledOnce());
      expect(permissions()).toEqual([...PROMOTED].sort());
      expect(useUIStore.getState().previewRole).toBe('Reception');
      useUIStore.getState().setPreviewRole(null);
    });

    it('changes nothing for equal permissions in another order', async () => {
      queryClient.setQueryData(
        meContextQueryKey,
        contextWith(['patient:update', 'patient:read']),
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(revalidate).not.toHaveBeenCalled();
      expect(queryClient.getQueryData(PATIENTS)).toBeDefined();
    });

    it('leaves another clinic’s answer, and one during a switch, alone', async () => {
      queryClient.setQueryData(meContextQueryKey, {
        ...contextWith(PROMOTED),
        activeOrganization: summary(OTHER_CLINIC, 'other'),
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      setSwitchInFlight(OTHER_CLINIC);
      queryClient.setQueryData(meContextQueryKey, contextWith(PROMOTED));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(revalidate).not.toHaveBeenCalled();
      expect(permissions()).toEqual(['patient:read', 'patient:update']);
    });

    it('reads me/context each minute while visible, and not while hidden', async () => {
      stop();
      vi.useFakeTimers();
      stop = startOrganizationAccessFollow({ revalidate });
      fetchMeContextMock.mockResolvedValue(contextWith(PROMOTED));
      const visibility = vi.spyOn(document, 'visibilityState', 'get');
      visibility.mockReturnValue('hidden');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchMeContextMock).not.toHaveBeenCalled();
      visibility.mockReturnValue('visible');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchMeContextMock).toHaveBeenCalledOnce();
      expect(permissions()).toEqual([...PROMOTED].sort());
      expect(revalidate).toHaveBeenCalledOnce();
    });

    // Its refusal ends the "session": `/login` reloaded each minute and lost the typed email.
    it('reads nothing signed out, though the store names the boot placeholder', async () => {
      stop();
      vi.useFakeTimers();
      clearAccessToken();
      queryClient.clear();
      useOrganizationStore.getState().clearOrganization();
      resolveOrganizationFromSubdomain();
      expect(useOrganizationStore.getState().organizationId).not.toBeNull();
      stop = startOrganizationAccessFollow({ revalidate });
      await vi.advanceTimersByTimeAsync(120_000);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(fetchMeContextMock).not.toHaveBeenCalled();
    });

    it('reads it when the tab is shown again, unless it was read a moment ago', async () => {
      fetchMeContextMock.mockResolvedValue(contextWith(PROMOTED));
      document.dispatchEvent(new Event('visibilitychange'));
      expect(fetchMeContextMock).not.toHaveBeenCalled();
      queryClient.setQueryData(
        meContextQueryKey,
        contextWith(['patient:read', 'patient:update']),
        { updatedAt: Date.now() - 31_000 },
      );
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.waitFor(() => expect(revalidate).toHaveBeenCalledOnce());
      expect(permissions()).toEqual([...PROMOTED].sort());
    });
  });

  it('drops a recheck a clinic switch overtook: the answer is about the clinic left', async () => {
    fetchOrganizationsMock.mockResolvedValue(BOTH_CLINICS);
    const read = Promise.withResolvers<MeContext>();
    fetchMeContextMock.mockReturnValue(read.promise);
    refusedRead('missing_permission');
    await vi.waitFor(() => expect(fetchMeContextMock).toHaveBeenCalledOnce());
    const moved = {
      ...contextWith(['patient:read']),
      activeOrganization: summary(OTHER_CLINIC, 'other'),
    };
    queryClient.setQueryData(meContextQueryKey, moved);
    deriveOrgContext(moved);
    read.resolve(contextWith([]));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(queryClient.getQueryData(meContextQueryKey)).toEqual(moved);
    expect(useOrganizationStore.getState().organizationId).toBe(OTHER_CLINIC);
    expect(revalidate).not.toHaveBeenCalled();
  });

  it('ignores a 403 that is not about the access (an MFA policy, a read-only plan)', async () => {
    refusedRead('mfa_required');
    refusedRead('organization_read_only');
    await Promise.resolve();

    expect(fetchMeContextMock).not.toHaveBeenCalled();
    expect(revalidate).not.toHaveBeenCalled();
  });
});
