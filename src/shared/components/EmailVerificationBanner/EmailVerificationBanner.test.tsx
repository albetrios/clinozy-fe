import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setTurnstileToken } from '@/shared/auth/captcha/turnstile-token-store.ts';

import { EmailVerificationBanner } from './EmailVerificationBanner.tsx';

const { useMeContextMock, sendCodeMock, ensureTokenMock, notifyMock } = vi.hoisted(
  () => ({
    ensureTokenMock: vi.fn(),
    notifyMock: { success: vi.fn(), error: vi.fn() },
    useMeContextMock: vi.fn(),
    sendCodeMock: vi.fn(),
  }),
);
vi.mock('@/shared/auth/captcha/useCaptchaIntent/index.ts', () => ({
  useCaptchaIntent: () => ({ challengeFor: null, ensureToken: ensureTokenMock }),
}));
vi.mock('@/shared/notify/index.ts', () => ({ notify: notifyMock }));
vi.mock('@/shared/hooks/useMeContext/index.ts', () => ({
  useMeContext: useMeContextMock,
}));
vi.mock('@/shared/api/auth-api.ts', () => ({
  authApi: { emailVerificationCodeSend: sendCodeMock },
}));

const ctx = (isEmailVerified: boolean, email = 'user@example.com') => ({
  data: { user: { isEmailVerified, email } },
});

beforeEach(() => ensureTokenMock.mockResolvedValue(true));
afterEach(() => vi.resetAllMocks());

describe('EmailVerificationBanner', () => {
  it('renders nothing when the email is verified', () => {
    useMeContextMock.mockReturnValue(ctx(true));
    const { container } = render(<EmailVerificationBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing while the context is loading', () => {
    useMeContextMock.mockReturnValue({ data: undefined });
    const { container } = render(<EmailVerificationBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a resend control when unverified and sends a sign-in code', async () => {
    useMeContextMock.mockReturnValue(ctx(false, 'user@example.com'));
    sendCodeMock.mockResolvedValue(undefined);
    const user = userEvent.setup();

    render(<EmailVerificationBanner />);
    // The shell's system-notice pill (`shell.md:63`) — its one shape.
    expect(screen.getByTestId('email-verify-banner')).toHaveAttribute(
      'data-slot',
      'notice-pill',
    );

    await user.click(screen.getByTestId('email-verify-resend'));
    await waitFor(() => expect(sendCodeMock).toHaveBeenCalledWith('user@example.com'));
  });

  // Bug 44: the button only spun when the safety check was blocked.
  it('says why nothing is sent when the safety check cannot load', async () => {
    useMeContextMock.mockReturnValue(ctx(false));
    ensureTokenMock.mockImplementation(
      async (_key: string, onRefused: (line: string) => void) => {
        onRefused('The safety check could not load.');
        return false;
      },
    );
    const user = userEvent.setup();
    render(<EmailVerificationBanner />);
    await user.click(screen.getByTestId('email-verify-resend'));

    await waitFor(() =>
      expect(notifyMock.error).toHaveBeenCalledWith('The safety check could not load.'),
    );
    expect(sendCodeMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('email-verify-resend')).toBeEnabled();
  });

  // A challenge nobody finishes leaves no token and no failure: the wait belongs to the press.
  it('can be pressed before the safety check has a token', async () => {
    setTurnstileToken(null);
    useMeContextMock.mockReturnValue(ctx(false));
    ensureTokenMock.mockReturnValue(new Promise(() => undefined));
    const user = userEvent.setup();
    render(<EmailVerificationBanner />);
    const resend = screen.getByTestId('email-verify-resend');
    expect(resend).toBeEnabled();
    expect(resend).not.toHaveAttribute('aria-busy', 'true');
    await user.click(resend);
    expect(ensureTokenMock).toHaveBeenCalledTimes(1);
    expect(resend).toBeDisabled();
  });

  it('reports a failed me/context rather than rendering nothing (X-1)', () => {
    // "No data" and "failed to load" looked identical here, so an unverified
    // user whose context call failed simply never saw the prompt. The failure
    // now toasts; the banner keeps its own shape rather than becoming an error
    // strip that pushes the page down.
    useMeContextMock.mockReturnValue(ctx(false));
    render(<EmailVerificationBanner />);
    expect(useMeContextMock).toHaveBeenCalledWith({ notifyOnError: true });
    expect(useMeContextMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ throwOnError: true }),
    );
  });

  it('never sends two codes for one double-click', async () => {
    // Both clicks land in the same frame — `disabled={sending}` has not
    // re-rendered yet, so only the synchronous ref can stop the second send.
    useMeContextMock.mockReturnValue(ctx(false, 'user@example.com'));
    sendCodeMock.mockResolvedValue(undefined);

    render(<EmailVerificationBanner />);
    const resend = screen.getByTestId('email-verify-resend');

    act(() => {
      resend.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      resend.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await waitFor(() => expect(sendCodeMock).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sendCodeMock).toHaveBeenCalledTimes(1);
  });
});
