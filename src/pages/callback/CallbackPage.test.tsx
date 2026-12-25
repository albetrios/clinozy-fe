import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

const {
  notifyErrorMock,
  captureAnalyticsMock,
  establishSessionMock,
  silentRefreshMock,
  stashMfaHandoffMock,
  skipAutoGoogleSignInMock,
  hasSessionHintMock,
  routeParamsHolder,
  navigateMock,
} = vi.hoisted(() => ({
  notifyErrorMock: vi.fn(),
  captureAnalyticsMock: vi.fn(),
  establishSessionMock: vi.fn(async () => undefined),
  silentRefreshMock: vi.fn(async () => undefined),
  stashMfaHandoffMock: vi.fn(),
  skipAutoGoogleSignInMock: vi.fn(),
  hasSessionHintMock: vi.fn(() => true),
  routeParamsHolder: { value: {} as Record<string, string> },
  navigateMock: vi.fn(),
}));

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    // The test router mounts the page at '/', so the $provider param is
    // injected here instead of via a real /callback/$provider match.
    useParams: () => routeParamsHolder.value,
    // The page is mounted at '/', so a real navigate would not move
    // window.location — capture the intent instead.
    useNavigate: () => navigateMock,
  };
});

vi.mock('@/shared/notify/index.ts', () => ({
  notify: {
    error: notifyErrorMock,
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    promise: vi.fn(),
    dismiss: vi.fn(),
  },
}));

vi.mock('@/shared/analytics/capture.ts', () => ({
  captureAnalyticsEvent: captureAnalyticsMock,
}));

vi.mock('@/shared/auth/service.ts', () => ({
  establishSession: establishSessionMock,
  silentRefresh: silentRefreshMock,
  // The boot exchange's hooks (`oauth-callback-sign-in.ts`): no sign-out pending.
  bootstrapWithSignIn: vi.fn(),
  isRevokePending: () => false,
}));

vi.mock('@/shared/auth/mfa-handoff.ts', () => ({
  stashMfaHandoff: stashMfaHandoffMock,
}));

vi.mock('@/shared/auth/auto-google-sign-in.ts', () => ({
  skipAutoGoogleSignIn: skipAutoGoogleSignInMock,
}));

vi.mock('@/shared/auth/session-lifetime.ts', () => ({
  hasSessionHint: hasSessionHintMock,
}));

import { authApi, MfaRequiredError } from '@/shared/api/auth-api.ts';
import { startOAuthCallbackSignIn } from '@/shared/auth/oauth-callback-sign-in.ts';

import { CallbackPage } from './CallbackPage.tsx';

beforeEach(() => {
  vi.resetAllMocks();
  // A browser that has signed in before, unless a test says otherwise: the
  // no-code fallback asks the server only then.
  hasSessionHintMock.mockReturnValue(true);
  routeParamsHolder.value = {};
  window.history.pushState({}, '', '/callback/google');
});

afterEach(() => {
  vi.restoreAllMocks();
  routeParamsHolder.value = {};
  window.history.pushState({}, '', '/callback/google');
});

/** A well-formed `state` — clinozy-be mints 32 random bytes hex-encoded (64 hex chars). */
const TEST_STATE = 'deadbeef'.repeat(8);

/** Arrange the provider param + the code/state the provider redirect carries. */
function arrangeProviderReturn() {
  routeParamsHolder.value = { provider: 'google' };
  window.history.pushState({}, '', `/callback/google?code=auth-code&state=${TEST_STATE}`);
}

describe('CallbackPage', () => {
  it('renders the spinner container while resolving the OAuth return', async () => {
    renderWithProviders(<CallbackPage />);
    expect(await screen.findByTestId('callback-page')).toBeInTheDocument();
  });

  it('forwards code+state to the provider named by the route and establishes the session', async () => {
    arrangeProviderReturn();
    const oauthCallbackSpy = vi
      .spyOn(authApi, 'oauthCallback')
      .mockResolvedValue({ accessToken: 'oauth-access-token' });

    renderWithProviders(<CallbackPage />);

    await waitFor(() =>
      expect(oauthCallbackSpy).toHaveBeenCalledWith('google', {
        code: 'auth-code',
        state: TEST_STATE,
      }),
    );
    await waitFor(() =>
      expect(establishSessionMock).toHaveBeenCalledWith('oauth-access-token'),
    );
    expect(silentRefreshMock).not.toHaveBeenCalled();
  });

  it('takes the exchange the boot started — the single-use code is never sent twice', async () => {
    arrangeProviderReturn();
    const oauthCallbackSpy = vi
      .spyOn(authApi, 'oauthCallback')
      .mockResolvedValue({ accessToken: 'oauth-access-token' });
    // main.tsx, on this very load, before the page's chunk had arrived.
    expect(startOAuthCallbackSignIn(window.location)).toBe(true);

    renderWithProviders(<CallbackPage />);

    await waitFor(() =>
      expect(establishSessionMock).toHaveBeenCalledWith('oauth-access-token'),
    );
    expect(oauthCallbackSpy).toHaveBeenCalledTimes(1);
    expect(establishSessionMock).toHaveBeenCalledTimes(1);
  });

  it('hands off to /mfa when the exchange reports a second factor is required', async () => {
    arrangeProviderReturn();
    vi.spyOn(authApi, 'oauthCallback').mockRejectedValue(
      new MfaRequiredError('mfa-session-token'),
    );

    renderWithProviders(<CallbackPage />);

    await waitFor(() =>
      expect(stashMfaHandoffMock).toHaveBeenCalledWith('mfa-session-token', '/'),
    );
    expect(establishSessionMock).not.toHaveBeenCalled();
  });

  it('skips auto-Google and bails to /login when the exchange fails', async () => {
    arrangeProviderReturn();
    vi.spyOn(authApi, 'oauthCallback').mockRejectedValue(new Error('state expired'));

    renderWithProviders(<CallbackPage />);

    await waitFor(() => expect(skipAutoGoogleSignInMock).toHaveBeenCalledTimes(1));
    expect(establishSessionMock).not.toHaveBeenCalled();
  });

  it('falls back to silentRefresh when code+state are absent', async () => {
    routeParamsHolder.value = { provider: 'google' };
    const oauthCallbackSpy = vi.spyOn(authApi, 'oauthCallback');
    renderWithProviders(<CallbackPage />);
    await waitFor(() => expect(silentRefreshMock).toHaveBeenCalledTimes(1));
    expect(oauthCallbackSpy).not.toHaveBeenCalled();
  });

  it('falls back to silentRefresh when the route carries no provider param', async () => {
    window.history.pushState(
      {},
      '',
      `/callback/google?code=auth-code&state=${TEST_STATE}`,
    );
    const oauthCallbackSpy = vi.spyOn(authApi, 'oauthCallback');
    renderWithProviders(<CallbackPage />);
    await waitFor(() => expect(silentRefreshMock).toHaveBeenCalledTimes(1));
    expect(oauthCallbackSpy).not.toHaveBeenCalled();
  });

  it('never forwards a malformed provider slug (falls back to silentRefresh)', async () => {
    routeParamsHolder.value = { provider: 'Not A Slug' };
    window.history.pushState(
      {},
      '',
      `/callback/google?code=auth-code&state=${TEST_STATE}`,
    );
    const oauthCallbackSpy = vi.spyOn(authApi, 'oauthCallback');
    renderWithProviders(<CallbackPage />);
    await waitFor(() => expect(silentRefreshMock).toHaveBeenCalledTimes(1));
    expect(oauthCallbackSpy).not.toHaveBeenCalled();
  });

  it('never forwards a state that is not our 64-hex mint (falls back to silentRefresh)', async () => {
    routeParamsHolder.value = { provider: 'google' };
    window.history.pushState(
      {},
      '',
      '/callback/google?code=auth-code&state=forged-state',
    );
    const oauthCallbackSpy = vi.spyOn(authApi, 'oauthCallback');
    renderWithProviders(<CallbackPage />);
    await waitFor(() => expect(silentRefreshMock).toHaveBeenCalledTimes(1));
    expect(oauthCallbackSpy).not.toHaveBeenCalled();
  });

  it('still exchanges a code without a session hint (a first sign-in has none)', async () => {
    arrangeProviderReturn();
    hasSessionHintMock.mockReturnValue(false);
    const oauthCallbackSpy = vi
      .spyOn(authApi, 'oauthCallback')
      .mockResolvedValue({ accessToken: 'oauth-access-token' });

    renderWithProviders(<CallbackPage />);

    await waitFor(() =>
      expect(establishSessionMock).toHaveBeenCalledWith('oauth-access-token'),
    );
    expect(oauthCallbackSpy).toHaveBeenCalledTimes(1);
    expect(notifyErrorMock).not.toHaveBeenCalled();
  });

  it('does not read an email OTP token from the URL (code-entry flow only)', async () => {
    routeParamsHolder.value = { provider: 'google' };
    window.history.pushState({}, '', '/callback/google?token=should_be_ignored');
    renderWithProviders(<CallbackPage />);
    expect(await screen.findByTestId('callback-page')).toBeInTheDocument();
    await waitFor(() => expect(silentRefreshMock).toHaveBeenCalledTimes(1));
  });
});

// ── CB-1 ────────────────────────────────────────────────────────────────────
// The failure path was a bare redirect out of an empty catch: the user watched a
// spinner, landed back on a plain login form with no toast, no banner and no clue
// that Google/GitHub had failed, and retried the same broken flow. Nothing was
// recorded either — the funnel only ever saw the two success events.
describe('CallbackPage failure reporting (CB-1)', () => {
  it('surfaces the failure and records it when the code exchange fails', async () => {
    routeParamsHolder.value = { provider: 'google' };
    window.history.pushState({}, '', `/callback/google?code=abc&state=${TEST_STATE}`);
    vi.spyOn(authApi, 'oauthCallback').mockRejectedValue(
      new Error('Token exchange failed'),
    );

    renderWithProviders(<CallbackPage />);

    await waitFor(() => expect(notifyErrorMock).toHaveBeenCalledTimes(1));
    expect(String(notifyErrorMock.mock.calls[0]?.[0])).toMatch(/token exchange failed/i);
    expect(captureAnalyticsMock).toHaveBeenCalledWith('auth_oauth_failed', {
      provider: 'google',
    });
    // ...and the login screen is told why, so it can say so in its own banner.
    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith({
        to: '/login',
        search: { error: 'oauth_failed' },
        replace: true,
      }),
    );
  });

  // A provider denial in a browser with no session hint has
  // nothing to restore: the refresh could only answer 401, and the browser logs
  // that failed request as a console error (Lighthouse best-practices on
  // /callback/google). The failure is reported exactly as that 401 was — without
  // the round trip.
  it.each([
    ['a provider denial', `/callback/google?error=access_denied&state=${TEST_STATE}`],
    [
      'a code we never minted a state for',
      '/callback/google?code=auth-code&state=forged',
    ],
  ])(
    'fails %s with no session hint to /login without asking the server',
    async (_case, url) => {
      routeParamsHolder.value = { provider: 'google' };
      window.history.pushState({}, '', url);
      hasSessionHintMock.mockReturnValue(false);
      const oauthCallbackSpy = vi.spyOn(authApi, 'oauthCallback');

      renderWithProviders(<CallbackPage />);

      await waitFor(() =>
        expect(navigateMock).toHaveBeenCalledWith({
          to: '/login',
          search: { error: 'oauth_failed' },
          replace: true,
        }),
      );
      expect(silentRefreshMock).not.toHaveBeenCalled();
      expect(oauthCallbackSpy).not.toHaveBeenCalled();
      expect(notifyErrorMock).toHaveBeenCalledTimes(1);
      expect(String(notifyErrorMock.mock.calls[0]?.[0])).toMatch(/didn.t complete/i);
      expect(captureAnalyticsMock).toHaveBeenCalledWith('auth_oauth_failed', {
        provider: 'google',
      });
      expect(skipAutoGoogleSignInMock).toHaveBeenCalledTimes(1);
    },
  );

  it('reports a failed silent refresh the same way', async () => {
    routeParamsHolder.value = { provider: 'google' };
    window.history.pushState({}, '', '/callback/google?error=access_denied');
    silentRefreshMock.mockRejectedValueOnce(new Error('No session'));

    renderWithProviders(<CallbackPage />);

    await waitFor(() => expect(notifyErrorMock).toHaveBeenCalledTimes(1));
    expect(captureAnalyticsMock).toHaveBeenCalledWith('auth_oauth_failed', {
      provider: 'google',
    });
  });

  // Back or a bookmark: the provider said nothing, so no sign-in failed.
  it.each([
    ['nothing to restore', false],
    ['a session that is over', true],
  ])('sends a bare visit with %s to /login quietly', async (_case, hint) => {
    routeParamsHolder.value = { provider: 'google' };
    window.history.pushState({}, '', '/callback/google');
    hasSessionHintMock.mockReturnValue(hint);
    silentRefreshMock.mockRejectedValue(new Error('No session'));

    renderWithProviders(<CallbackPage />);

    await waitFor(() =>
      expect(navigateMock).toHaveBeenCalledWith({ to: '/login', replace: true }),
    );
    expect(silentRefreshMock).toHaveBeenCalledTimes(hint ? 1 : 0);
    expect(notifyErrorMock).not.toHaveBeenCalled();
    expect(captureAnalyticsMock).not.toHaveBeenCalled();
    expect(skipAutoGoogleSignInMock).toHaveBeenCalledTimes(1);
  });

  // Regression (CB-2): the exchange used to run with no cancellation, so a user
  // who left the callback screen mid-flight — a back gesture is enough — was
  // yanked back off whatever page they had just opened, and a completion event
  // was logged for a screen nobody was looking at.
  it('does not navigate or log a completion once the user has left', async () => {
    routeParamsHolder.value = { provider: 'google' };
    window.history.pushState({}, '', `/callback/google?code=abc&state=${TEST_STATE}`);

    let resolveExchange: ((v: unknown) => void) | undefined;
    vi.spyOn(authApi, 'oauthCallback').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveExchange = resolve;
        }) as never,
    );

    const { unmount } = renderWithProviders(<CallbackPage />);
    await waitFor(() => expect(authApi.oauthCallback).toHaveBeenCalled());

    unmount(); // the user navigates away
    resolveExchange?.({ accessToken: 'late-token' });
    await waitFor(() => expect(establishSessionMock).toHaveBeenCalled());

    expect(navigateMock).not.toHaveBeenCalled();
    expect(captureAnalyticsMock).not.toHaveBeenCalledWith(
      'auth_oauth_completed',
      expect.anything(),
    );
  });

  it('stays silent on the success path', async () => {
    routeParamsHolder.value = { provider: 'google' };
    window.history.pushState({}, '', `/callback/google?code=abc&state=${TEST_STATE}`);
    vi.spyOn(authApi, 'oauthCallback').mockResolvedValue({
      accessToken: 'oauth-access-token',
    } as never);

    renderWithProviders(<CallbackPage />);

    await waitFor(() => expect(establishSessionMock).toHaveBeenCalled());
    expect(notifyErrorMock).not.toHaveBeenCalled();
    expect(captureAnalyticsMock).not.toHaveBeenCalledWith(
      'auth_oauth_failed',
      expect.anything(),
    );
  });
});
