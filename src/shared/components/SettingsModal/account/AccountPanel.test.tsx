import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type { AuthUser } from '@/shared/auth/types.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import type { MeContext } from '@/shared/tenancy/me-context.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

const { deleteAccount, forceLogout, notifySuccess, notifyError } = vi.hoisted(() => ({
  deleteAccount: vi.fn(),
  forceLogout: vi.fn(),
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));

/** AccountPanel uses `useMutation` (QueryClient) but no router — wrap sync. */
function renderQ(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

vi.mock('@/shared/api/auth-api.ts', () => ({ authApi: { deleteAccount } }));
vi.mock('@/shared/auth/token.ts', () => ({ getAccessToken: () => 'test-token' }));
vi.mock('@/shared/auth/service.ts', () => ({ forceLogout }));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: { success: notifySuccess, error: notifyError },
}));
// The dialog has its own suite; the guard around it is the real one.
vi.mock('@/shared/components/StepUpDialog/StepUpDialog.tsx', () => ({
  StepUpDialog: ({ onVerified }: { onVerified: (factor: 'email') => void }) => (
    <button
      type="button"
      data-testid="step-up-dialog"
      onClick={() => onVerified('email')}
    >
      verify
    </button>
  ),
}));

// Leave clinic: whose membership, in which clinic — and the deferred leave it starts.
const me = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock('@/shared/hooks/useMeContext/index.ts', () => ({
  useMeContext: () => ({ data: me.data }),
}));
// Your membership as read fresh for the active clinic (not the cached context's).
const mine = vi.hoisted(() => ({
  membership: { id: undefined as string | null | undefined, failure: null as unknown },
}));
vi.mock('@/shared/hooks/useMyMembership/index.ts', () => ({
  useMyMembership: () => mine.membership,
}));
const scheduled = vi.hoisted(() => ({ schedule: vi.fn() }));
vi.mock('@/shared/hooks/useDeferredRowRemoval/index.ts', () => ({
  useDeferredRowRemoval: () => scheduled.schedule,
}));

import { AccountPanel } from './AccountPanel.tsx';

const USER = { id: 'usr_1', email: 'you@acme.test', role: 'user' } as AuthUser;

describe('AccountPanel', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    deleteAccount.mockResolvedValue(undefined);
    useAuthStore.setState({ user: USER });
  });
  afterEach(() => useAuthStore.getState().clearAuth());

  it('renders account info and danger zone from the auth store', () => {
    renderQ(<AccountPanel />);
    expect(screen.getByTestId('settings-section-account')).toBeInTheDocument();
    expect(screen.getByTestId('danger-zone')).toBeInTheDocument();
    expect(screen.getByTestId('account-delete')).toBeInTheDocument();
    expect(screen.getByText('you@acme.test')).toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderQ(<AccountPanel />);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('deletes via DELETE /users/me and tears down the session on confirm', async () => {
    const user = userEvent.setup();
    renderQ(<AccountPanel />);

    await user.click(screen.getByTestId('account-delete'));
    await user.click(await screen.findByTestId('account-delete-confirm'));

    // Real API call — not a fake success toast.
    await waitFor(() => expect(deleteAccount).toHaveBeenCalledWith('test-token'));
    expect(forceLogout).toHaveBeenCalledTimes(1);
    expect(notifySuccess).toHaveBeenCalledTimes(1);
  });

  it('confirms it’s you on the step-up 403, then deletes the account', async () => {
    // Regression: clinozy-be gates DELETE /users/me behind a recent step-up, which a
    // sign-in does not open — so the bare call was refused every single time.
    const user = userEvent.setup();
    deleteAccount.mockRejectedValueOnce(
      new HttpError('Forbidden', 403, '/api/v1/users/me', 'DELETE', {
        error: { detail: 'Recent step-up authentication is required for this action' },
      }),
    );
    renderQ(<AccountPanel />);

    await user.click(screen.getByTestId('account-delete'));
    await user.click(await screen.findByTestId('account-delete-confirm'));

    // The check opens on its own: the confirm is answered, and nothing is an error yet.
    const stepUp = await screen.findByTestId('step-up-dialog');
    expect(notifyError).not.toHaveBeenCalled();
    expect(forceLogout).not.toHaveBeenCalled();

    await user.click(stepUp);
    await waitFor(() => expect(deleteAccount).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(forceLogout).toHaveBeenCalledWith({ reason: 'logout' }));
    expect(notifySuccess).toHaveBeenCalledTimes(1);
  });

  it('surfaces an error and keeps the session when deletion fails', async () => {
    const user = userEvent.setup();
    deleteAccount.mockRejectedValueOnce(new Error('Account deletion failed (500)'));
    renderQ(<AccountPanel />);

    await user.click(screen.getByTestId('account-delete'));
    await user.click(await screen.findByTestId('account-delete-confirm'));

    await waitFor(() => expect(notifyError).toHaveBeenCalledTimes(1));
    expect(forceLogout).not.toHaveBeenCalled();
    expect(notifySuccess).not.toHaveBeenCalled();
    // The confirm stays, so the same press can try again.
    expect(screen.getByTestId('account-delete-confirm')).toBeEnabled();
  });

  describe('Leave clinic (bug 206: a member the Users page is closed to can still leave)', () => {
    const CLINIC = { id: 'org_cresence', name: 'Cresence Skin' };

    /** Signed in to a clinic as `role` (the main role), with a membership. */
    function signedInAs(
      roleName: string,
      {
        isSystem = true,
        type = 'TEAM' as 'TEAM' | 'PERSONAL',
        membershipId = 'mem_you' as string | null,
      } = {},
    ) {
      useOrganizationStore.setState({
        organizationId: CLINIC.id,
        organizationType: type,
      });
      me.data = {
        activeOrganization: CLINIC,
        membershipId,
        myRoles: [{ id: 'rol_main', name: roleName, isSystem }],
      } as unknown as MeContext;
      mine.membership = { id: membershipId, failure: null };
    }

    beforeEach(() => {
      scheduled.schedule.mockReset();
      me.data = undefined;
      mine.membership = { id: undefined, failure: null };
    });
    afterEach(() => {
      me.data = undefined;
      useOrganizationStore.setState({ organizationId: null, organizationType: null });
    });

    it.each(['Doctor', 'Front desk', 'Therapist', 'Admin'])(
      'offers a %s (not the owner) "Leave clinic" beside Delete account',
      async (role) => {
        signedInAs(role);
        renderWithProviders(<AccountPanel />);
        const danger = await screen.findByTestId('danger-zone');
        expect(within(danger).getByTestId('account-leave-clinic')).toHaveTextContent(
          'Leave clinic',
        );
        expect(within(danger).getByTestId('account-delete')).toBeInTheDocument();
      },
    );

    it('never offers the owner to leave', async () => {
      signedInAs('Owner');
      renderWithProviders(<AccountPanel />);
      await screen.findByTestId('danger-zone');
      expect(screen.queryByTestId('account-leave-clinic')).not.toBeInTheDocument();
    });

    it('offers nothing on a personal workspace', async () => {
      signedInAs('Owner', { type: 'PERSONAL' });
      renderWithProviders(<AccountPanel />);
      await screen.findByTestId('danger-zone');
      expect(screen.queryByTestId('account-leave-clinic')).not.toBeInTheDocument();
    });

    it('offers nothing without a membership', async () => {
      signedInAs('Doctor', { membershipId: null });
      renderWithProviders(<AccountPanel />);
      await screen.findByTestId('danger-zone');
      expect(screen.queryByTestId('account-leave-clinic')).not.toBeInTheDocument();
    });

    it.each([
      ['still loads', { id: undefined, failure: null }],
      ['could not be read', { id: 'mem_you', failure: { kind: 'network' } }],
    ])('offers nothing while your membership %s', async (_case, membership) => {
      signedInAs('Doctor');
      mine.membership = membership;
      renderWithProviders(<AccountPanel />);
      await screen.findByTestId('danger-zone');
      expect(screen.queryByTestId('account-leave-clinic')).not.toBeInTheDocument();
    });

    it('never offers the owner of the clinic just switched to, off the last clinic’s membership', async () => {
      // A member (Doctor) of A who owns B switched A → B: the cached context names B, but still
      // holds A's membership and roles; B's membership, read fresh, is the owner's.
      signedInAs('Doctor', { membershipId: 'mem_in_a' });
      mine.membership = { id: 'mem_owner_in_b', failure: null };
      renderWithProviders(<AccountPanel />);
      await screen.findByTestId('danger-zone');
      expect(screen.queryByTestId('account-leave-clinic')).not.toBeInTheDocument();
    });

    it('never offers a member who holds the owner role beside another', async () => {
      signedInAs('Doctor');
      (me.data as { myRoles: unknown[] }).myRoles.push({
        id: 'rol_owner',
        name: 'Owner',
        isSystem: true,
      });
      renderWithProviders(<AccountPanel />);
      await screen.findByTestId('danger-zone');
      expect(screen.queryByTestId('account-leave-clinic')).not.toBeInTheDocument();
    });

    it('asks the same question, then starts the deferred leave with a 10s Undo', async () => {
      const user = userEvent.setup();
      signedInAs('Doctor');
      renderWithProviders(<AccountPanel />);
      await user.click(await screen.findByTestId('account-leave-clinic'));
      const dialog = await screen.findByTestId('confirm-dialog');
      expect(within(dialog).getByText('Leave Cresence Skin?')).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Stay' })).toBeInTheDocument();

      await user.click(within(dialog).getByTestId('confirm-accept'));
      await waitFor(() => expect(scheduled.schedule).toHaveBeenCalledTimes(1));
      expect(scheduled.schedule.mock.calls[0]?.[0]).toMatchObject({
        id: 'mem_you',
        kind: 'leave',
        pendingMessage: 'Leaving Cresence Skin…',
        committedMessage: 'You left Cresence Skin',
        delayMs: 10_000,
      });
      await waitFor(() =>
        expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument(),
      );
    });

    it('starts one removal on a double click of "Leave clinic"', async () => {
      const user = userEvent.setup();
      signedInAs('Front desk');
      renderWithProviders(<AccountPanel />);
      await user.click(await screen.findByTestId('account-leave-clinic'));
      await user.dblClick(await screen.findByTestId('confirm-accept'));
      await waitFor(() => expect(scheduled.schedule).toHaveBeenCalled());
      expect(scheduled.schedule).toHaveBeenCalledTimes(1);
    });
  });
});
