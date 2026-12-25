import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { platformConfig } from '@/core/config/env.ts';
import { queryClient } from '@/core/http/queryClient.ts';
import type * as BranchesApi from '@/shared/api/app/branches-api.ts';
import { branchQueryKeys } from '@/shared/api/app/branches-api.ts';
import { clearAccessToken, setAccessToken } from '@/shared/auth/token.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import {
  ensureMyInvitations,
  myInvitationsQueryKey,
} from '@/shared/tenancy/my-invitations.ts';

import { prefetchShellData, startSignInReads } from './shell-data-prefetch.ts';

const { fetchAllPages, fetchActiveBranches } = vi.hoisted(() => ({
  fetchAllPages: vi.fn(),
  fetchActiveBranches: vi.fn(),
}));
vi.mock('@/shared/api/fetch-all-pages.ts', () => ({ fetchAllPages }));
vi.mock('@/shared/api/app/branches-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof BranchesApi>()),
  fetchActiveBranches,
}));

function tokenFor(org: string | null): string {
  return `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ org })).replaceAll('=', '')}.c2ln`;
}

describe('prefetchShellData', () => {
  afterEach(() => {
    queryClient.clear();
    fetchActiveBranches.mockReset();
  });

  it('fills the branches entry the shell’s hook reads', async () => {
    fetchActiveBranches.mockResolvedValue([]);
    await expect(prefetchShellData('org_a')).resolves.toBeUndefined();
    expect(queryClient.getQueryData(branchQueryKeys.active('org_a'))).toEqual([]);
  });

  it('swallows a failed read, so the shell loader never fails on its warm-up', async () => {
    // A 4xx is not retried (queryClient's retry rule), so the rejection settles at once.
    fetchActiveBranches.mockRejectedValue(
      new HttpError('Forbidden', 403, '/app/branches', 'GET', {}),
    );
    await expect(prefetchShellData('org_a')).resolves.toBeUndefined();
    expect(fetchActiveBranches).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(branchQueryKeys.active('org_a'))).toBeUndefined();
  });
});

describe('startSignInReads', () => {
  beforeEach(() => {
    fetchAllPages.mockReset().mockResolvedValue([]);
    fetchActiveBranches.mockReset().mockResolvedValue([]);
  });

  afterEach(() => {
    queryClient.clear();
    clearAccessToken();
  });

  it('reads the invitations and the branches of the clinic the token names', async () => {
    setAccessToken(tokenFor('org_a'));
    await startSignInReads(tokenFor('org_a'));

    expect(queryClient.getQueryData(myInvitationsQueryKey)).toEqual([]);
    expect(queryClient.getQueryData(branchQueryKeys.active('org_a'))).toEqual([]);
  });

  it('is joined by the landing decision, which sends no second request', async () => {
    setAccessToken(tokenFor(null));
    const reads = startSignInReads(tokenFor(null));

    await expect(ensureMyInvitations()).resolves.toEqual([]);
    await reads;

    expect(fetchAllPages).toHaveBeenCalledOnce();
  });

  it('reads no branches for a token that names no clinic', async () => {
    setAccessToken(tokenFor(null));
    await startSignInReads(tokenFor(null));

    expect(fetchAllPages).toHaveBeenCalledOnce();
    expect(fetchActiveBranches).not.toHaveBeenCalled();
  });

  it('reads nothing once a newer sign-in holds the token', async () => {
    setAccessToken(tokenFor('org_b'));
    await startSignInReads(tokenFor('org_a'));

    expect(fetchAllPages).not.toHaveBeenCalled();
    expect(fetchActiveBranches).not.toHaveBeenCalled();
  });

  it('reads nothing in a deployment set to have no clinics', async () => {
    const overrides = platformConfig.deploymentOverrides;
    const held = overrides.teamOrganizations;
    overrides.teamOrganizations = false;
    setAccessToken(tokenFor('org_a'));
    await startSignInReads(tokenFor('org_a'));
    overrides.teamOrganizations = held;

    expect(fetchAllPages).not.toHaveBeenCalled();
    expect(fetchActiveBranches).not.toHaveBeenCalled();
  });

  it('leaves a failed read to the later readers', async () => {
    fetchAllPages.mockRejectedValue(
      new HttpError('Forbidden', 403, '/users/me/membership-invitations', 'GET', {}),
    );
    setAccessToken(tokenFor(null));

    await expect(startSignInReads(tokenFor(null))).resolves.toBeUndefined();
  });
});
