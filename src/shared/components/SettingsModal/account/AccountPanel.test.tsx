import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type { AuthUser } from '@/shared/auth/types.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';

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
});
