import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthUser } from '@/shared/auth/types.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

// The real deferred leave behind the real Undo toast; only the wire and the toast UI are fakes.
const notify = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
  loading: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock('@/shared/notify/notify.ts', () => ({
  notify,
  TOAST_DURATION_MS: { default: 5_200, error: 9_000 },
}));
const api = vi.hoisted(() => ({ leaveOrganization: vi.fn() }));
vi.mock('@/shared/api/organization-api.ts', () => api);
vi.mock('@/shared/auth/token.ts', () => ({
  getAccessToken: () => 'token',
  organizationClaimOf: () => 'org_cresence',
}));
vi.mock('@/shared/tenancy/switch.ts', () => ({
  renewSessionAfterLeaving: vi.fn().mockResolvedValue(false),
}));
vi.mock('@/shared/hooks/useMeContext/index.ts', () => ({
  useMeContext: () => ({
    data: {
      activeOrganization: { id: 'org_cresence', name: 'Cresence Skin' },
      membershipId: 'mem_leaver',
      myRoles: [{ id: 'rol_doctor', name: 'Doctor', isSystem: true }],
    },
  }),
}));

vi.mock('@/shared/hooks/useMyMembership/index.ts', () => ({
  useMyMembership: () => ({ id: 'mem_leaver', failure: null }),
}));

import { AccountPanel } from './AccountPanel.tsx';

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Presses Undo on the "Leaving Cresence Skin…" toast. */
function undo() {
  const call = notify.success.mock.calls.findLast(
    ([message]) => message === 'Leaving Cresence Skin…',
  ) as [string, { action: { onClick: () => void } }];
  act(() => call[1].action.onClick());
}

/** Settings › Account, Leave clinic confirmed — then Settings closes 2s later. */
async function leaveThenCloseSettings() {
  const view = renderWithProviders(<AccountPanel />);
  await pass(0);
  fireEvent.click(await screen.findByTestId('account-leave-clinic'));
  await pass(0);
  fireEvent.click(await screen.findByTestId('confirm-accept'));
  await pass(2_000);
  view.unmount();
}

describe('AccountPanel — Leave clinic outlives Settings (bug 206)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.resetAllMocks();
    localStorage.clear();
    api.leaveOrganization.mockResolvedValue(undefined);
    useAuthStore.setState({ user: { id: 'usr_leaver', email: 'l@x.test' } as AuthUser });
    useOrganizationStore.setState({
      organizationId: 'org_cresence',
      organizationType: 'TEAM',
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    useAuthStore.getState().clearAuth();
    useOrganizationStore.setState({ organizationId: null, organizationType: null });
  });

  it('sends nothing until the 10s are up, though Settings closed at 2s', async () => {
    await leaveThenCloseSettings();
    expect(api.leaveOrganization).not.toHaveBeenCalled();
    await pass(7_000);
    expect(api.leaveOrganization).not.toHaveBeenCalled();
    await pass(1_500);
    expect(api.leaveOrganization).toHaveBeenCalledTimes(1);
  });

  it('keeps Undo working after Settings closed: Undo at 5s sends nothing', async () => {
    await leaveThenCloseSettings();
    await pass(3_000);
    undo();
    await pass(20_000);
    expect(api.leaveOrganization).not.toHaveBeenCalled();
  });
});
