import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { orgQueryKeys } from '@/shared/api/organization-query-keys.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

const { inviteMember, resendInvitation } = vi.hoisted(() => ({
  inviteMember: vi.fn(),
  resendInvitation: vi.fn(),
}));
vi.mock('@/shared/api/organization-api.ts', () => ({
  inviteMember,
  resendInvitation,
}));
const { notifySuccess, notifyError } = vi.hoisted(() => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: { success: notifySuccess, error: notifyError },
}));

import { useInviteMember, useResendInvitation } from './useInvitations.ts';

const ORG = 'org_aaaaaaaaaaaaaaaaaaaaa';
const EXPIRES = '2026-10-01T00:00:00.000Z';

let client: QueryClient;
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.resetAllMocks();
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Number.POSITIVE_INFINITY },
      mutations: { retry: false },
    },
  });
  useOrganizationStore.setState({ organizationId: ORG });
});

afterEach(() => {
  useOrganizationStore.getState().clearOrganization();
});

describe('useInviteMember', () => {
  it('invites via inviteMember and invalidates the MEMBERS list (not invitations)', async () => {
    // Invited people land in the members list as INVITED — that's what must
    // refetch, so the new invitee shows up without a manual reload.
    inviteMember.mockResolvedValue({ id: 'mem_new', email: 'new@x.test' });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useInviteMember(), { wrapper });

    result.current.mutate({ email: 'new@x.test', roleIds: ['rol_1'] });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(inviteMember).toHaveBeenCalledWith({
      invite: { email: 'new@x.test', roleIds: ['rol_1'] },
      idempotencyKey: expect.any(String),
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: orgQueryKeys.members(ORG) });
    expect(notifySuccess).toHaveBeenCalledTimes(1);
  });
});

describe('useResendInvitation', () => {
  it('resends by the MEMBERSHIP id, refreshes the members list and names the invitee', async () => {
    resendInvitation.mockResolvedValue({ email: 'late@x.test', expiresAt: EXPIRES });
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHook(() => useResendInvitation(), { wrapper });

    result.current.mutate('mem_invited');

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(resendInvitation).toHaveBeenCalledWith('mem_invited', expect.any(String));
    // The row's expiry moved, so the list must refetch to show it.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: orgQueryKeys.members(ORG) });
    expect(notifySuccess).toHaveBeenCalledWith(expect.stringContaining('late@x.test'));
  });

  it("surfaces clinozy-be's refusal as an error toast, never a success", async () => {
    resendInvitation.mockRejectedValue(new Error('rate limited'));
    const { result } = renderHook(() => useResendInvitation(), { wrapper });

    result.current.mutate('mem_invited');

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(notifyError).toHaveBeenCalledTimes(1);
    expect(notifySuccess).not.toHaveBeenCalled();
  });
});
