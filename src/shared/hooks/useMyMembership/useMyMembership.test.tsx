import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/tenancy/my-membership.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  findMyMembershipId: vi.fn(),
}));
import type { AuthUser } from '@/shared/auth/types.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { findMyMembershipId } from '@/shared/tenancy/my-membership.ts';

import { useMyMembership } from './useMyMembership.ts';

function renderMine() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useMyMembership(), { wrapper });
}

describe('useMyMembership', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useAuthStore.setState({ user: null });
    useOrganizationStore.setState({ organizationId: null });
  });

  it('looks up the signed-in member in the active organization', async () => {
    vi.mocked(findMyMembershipId).mockResolvedValue('mem_me');
    useAuthStore.setState({
      user: { id: 'usr_me', email: 'me@x.test', role: 'user' } as AuthUser,
    });
    useOrganizationStore.setState({ organizationId: 'org_a' });

    const { result } = renderMine();

    await waitFor(() => expect(result.current.id).toBe('mem_me'));
    expect(findMyMembershipId).toHaveBeenCalledTimes(1);
    expect(findMyMembershipId).toHaveBeenCalledWith('org_a');
  });

  it('waits — undefined, no lookup — until both the user and the organization are known', () => {
    useAuthStore.setState({
      user: { id: 'usr_me', email: 'me@x.test', role: 'user' } as AuthUser,
    });

    const { result } = renderMine();

    expect(result.current.id).toBeUndefined();
    expect(findMyMembershipId).not.toHaveBeenCalled();
  });

  it('says when it could not be read, and reads it again (bug 75)', async () => {
    vi.mocked(findMyMembershipId)
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue('mem_me');
    useAuthStore.setState({
      user: { id: 'usr_me', email: 'me@x.test', role: 'user' } as AuthUser,
    });
    useOrganizationStore.setState({ organizationId: 'org_a' });

    const { result } = renderMine();

    await waitFor(() => expect(result.current.failure).not.toBeNull());
    act(() => result.current.failure?.onRetry?.());
    await waitFor(() => expect(result.current).toEqual({ id: 'mem_me', failure: null }));
  });
});
