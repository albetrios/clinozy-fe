import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { queryClient } from '@/core/http/queryClient.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { notify } from '@/shared/notify/index.ts';

import {
  type MeContext,
  meContextQueryKey,
  type OrganizationSummary,
} from './me-context.ts';
import type * as MyOrganizationSummariesModule from './my-organization-summaries.ts';
import { myOrganizationsQueryKey } from './my-organization-summaries.ts';

const { fetchOrganizationsMock, renewMock } = vi.hoisted(() => ({
  fetchOrganizationsMock: vi.fn(),
  renewMock: vi.fn(),
}));
vi.mock('./my-organization-summaries.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof MyOrganizationSummariesModule>()),
  fetchMyOrganizationSummaries: fetchOrganizationsMock,
}));
vi.mock('./switch.ts', () => ({ renewSessionAfterLeaving: renewMock }));
vi.mock('@/shared/notify/index.ts', () => ({ notify: { info: vi.fn() } }));

import { leaveLostOrganization, lostOrganization } from './lost-organization.ts';

const summary = (
  slug: string,
  overrides: Partial<OrganizationSummary> = {},
): OrganizationSummary => ({
  id: `org_${slug}`,
  name: `Clinic ${slug}`,
  slug,
  type: 'TEAM',
  status: 'ACTIVE',
  logoUrl: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const HERE = summary('here');
const OTHER = summary('other');

function given(active: OrganizationSummary | null, mine?: OrganizationSummary[]) {
  queryClient.setQueryData(meContextQueryKey, {
    activeOrganization: active,
  } as MeContext);
  if (mine) queryClient.setQueryData(myOrganizationsQueryKey, mine);
}

beforeEach(() => {
  vi.mocked(notify.info).mockReset();
  fetchOrganizationsMock.mockReset();
  renewMock.mockReset().mockImplementation(async () => {
    given(OTHER, [OTHER]);
    return true;
  });
});
afterEach(() => queryClient.clear());

describe('lostOrganization', () => {
  it('names the open clinic the person’s list no longer has', () => {
    given(HERE, [OTHER]);
    expect(lostOrganization()).toEqual(HERE);
  });

  it.each([
    ['the clinic is live — a wrong link inside it', HERE, [HERE, OTHER]],
    ['the clinic is suspended', HERE, [summary('here', { status: 'SUSPENDED' })]],
    ['the list was never read', HERE, undefined],
    ['a personal workspace is open', summary('me', { type: 'PERSONAL' }), [OTHER]],
    ['no clinic is open', null, [OTHER]],
  ])('is null when %s', (_when, active, mine) => {
    given(active, mine);
    expect(lostOrganization()).toBeNull();
  });
});

describe('leaveLostOrganization (bug 33)', () => {
  it('asks clinozy-be nothing while the open clinic is live', async () => {
    given(HERE, [HERE]);
    await leaveLostOrganization();
    expect(fetchOrganizationsMock).not.toHaveBeenCalled();
    expect(renewMock).not.toHaveBeenCalled();
  });

  it('renews the session once and says which clinic, however often it is pressed', async () => {
    given(HERE, [OTHER]);
    fetchOrganizationsMock.mockResolvedValue([OTHER]);
    await Promise.all([leaveLostOrganization(), leaveLostOrganization()]);
    expect(fetchOrganizationsMock).toHaveBeenCalledOnce();
    expect(renewMock).toHaveBeenCalledOnce();
    expect(notify.info).toHaveBeenCalledOnce();
    expect(notify.info).toHaveBeenCalledWith(
      'You no longer have access to Clinic here',
      expect.objectContaining({ id: 'organization-lost' }),
    );
  });

  it('stays in a clinic only the cached list was missing — one just made or joined', async () => {
    given(HERE, [OTHER]);
    fetchOrganizationsMock.mockResolvedValue([OTHER, HERE]);
    await leaveLostOrganization();
    expect(renewMock).not.toHaveBeenCalled();
    expect(notify.info).not.toHaveBeenCalled();
  });

  it('says nothing when a switch the person started has taken the session on', async () => {
    given(HERE, [OTHER]);
    fetchOrganizationsMock.mockResolvedValue([OTHER]);
    renewMock.mockResolvedValue(false);
    await leaveLostOrganization();
    expect(notify.info).not.toHaveBeenCalled();
  });

  it('drops nothing without internet, and a second press tries again', async () => {
    given(HERE, [OTHER]);
    const offline = new HttpError('Network error', 0, '/users/me/organizations', 'GET');
    fetchOrganizationsMock.mockRejectedValueOnce(offline);
    await expect(leaveLostOrganization()).rejects.toBe(offline);
    expect(renewMock).not.toHaveBeenCalled();
    expect(lostOrganization()).toEqual(HERE);

    fetchOrganizationsMock.mockResolvedValue([OTHER]);
    await leaveLostOrganization();
    expect(renewMock).toHaveBeenCalledOnce();
  });
});
