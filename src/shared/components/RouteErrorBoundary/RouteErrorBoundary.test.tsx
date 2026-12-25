import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type * as MfaApi from '@/shared/api/mfa-api.ts';
import type * as AuthService from '@/shared/auth/service.ts';
import type * as ErrorHandler from '@/shared/errors/errorHandler.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import {
  FALLBACK_BUTTON_CLASS,
  FallbackState,
  RouteErrorBoundary,
} from './RouteErrorBoundary.tsx';

const { logoutMock, getMfaStatusMock, reportErrorMock } = vi.hoisted(() => ({
  logoutMock: vi.fn(() => Promise.resolve()),
  getMfaStatusMock: vi.fn(() => Promise.resolve(false)),
  reportErrorMock: vi.fn(),
}));
vi.mock('@/shared/auth/service.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof AuthService>()),
  logout: logoutMock,
}));
vi.mock('@/shared/errors/errorHandler.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof ErrorHandler>()),
  reportError: reportErrorMock,
}));
// The 2FA read itself (`GET /auth/me/mfa`); the hook and its cache are the real ones.
vi.mock('@/shared/api/mfa-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof MfaApi>()),
  getMfaStatus: getMfaStatusMock,
}));

beforeEach(() => {
  logoutMock.mockReset().mockResolvedValue(undefined);
  getMfaStatusMock.mockReset().mockResolvedValue(false);
  reportErrorMock.mockReset();
});

/** clinozy-be's answer for a clinic whose owner requires 2FA this session has not proved. */
function twoFactorRequired(): HttpError {
  return new HttpError('Forbidden', 403, '/api/v1/auth/switch-to-organization', 'POST', {
    error: { reason: 'mfa_required', detail: 'This organization requires 2FA.' },
  });
}

function renderBoundary(error: unknown, reset = vi.fn(), initialEntries = ['/']) {
  return {
    reset,
    // ErrorComponentProps also carries router internals we don't use; the
    // component only reads `error` and `reset`.
    ...renderWithProviders(
      <RouteErrorBoundary
        error={error as Error}
        reset={reset}
        info={{ componentStack: '' }}
      />,
      { initialEntries },
    ),
  };
}

describe('RouteErrorBoundary', () => {
  it('says so in our own words, scoped to the island — never the thrown message', async () => {
    renderBoundary(new Error('island exploded'));
    expect(await screen.findByTestId('route-error-boundary')).toBeInTheDocument();
    expect(
      screen.getByText('Something went wrong rendering this page.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/island exploded/)).not.toBeInTheDocument();
  });

  it('runs the route again on Try again — a loader’s error stays on the match otherwise', async () => {
    const user = userEvent.setup();
    const { reset, router } = renderBoundary(new Error('boom'));
    const invalidate = vi.spyOn(router, 'invalidate');
    await user.click(await screen.findByTestId('route-error-retry'));
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('offers a way home', async () => {
    renderBoundary(new Error('boom'));
    expect(await screen.findByRole('link', { name: 'Go home' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('has no a11y violations', async () => {
    const { container } = renderBoundary(new Error('boom'));
    await screen.findByTestId('route-error-boundary');
    expect(await axe(container)).toHaveNoViolations();
  });

  it("draws the design's empty state in the blush tone of trouble", async () => {
    renderBoundary(new Error('boom'));
    const boundary = await screen.findByTestId('route-error-boundary');
    expect(boundary).toHaveAttribute('data-tone', 'blush');
    expect(
      screen.getByRole('heading', { level: 2, name: 'This page hit an error' }),
    ).toHaveClass('text-title');
    // The 36px buttons in EmptyStateAction's look.
    expect(screen.getByTestId('route-error-retry')).toHaveClass(
      ...FALLBACK_BUTTON_CLASS.split(' '),
    );
  });

  describe('a 429', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('waits out the server’s delay with the notice, then loads the route by itself', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const error = new HttpError('slow down', 429, '/api/v1/app/patients', 'GET', {
        error: { retry_after: 2 },
      });
      const { reset } = renderBoundary(error);
      expect(await screen.findByTestId('rate-limit-notice')).toHaveTextContent(
        '2 seconds',
      );
      expect(reset).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2100);
      expect(reset).toHaveBeenCalledTimes(1);
    });
  });

  describe('a clinic that requires two-factor authentication (403 mfa_required)', () => {
    it('says so and opens Settings → Security over the same page', async () => {
      const user = userEvent.setup();
      const { router } = renderBoundary(twoFactorRequired(), vi.fn(), ['/?view=team']);
      expect(await screen.findByTestId('route-error-two-factor')).toBeInTheDocument();
      expect(
        screen.getByRole('heading', {
          name: 'This clinic needs two-factor authentication',
        }),
      ).toBeInTheDocument();
      expect(screen.queryByTestId('route-error-boundary')).not.toBeInTheDocument();
      // The way out: another clinic may ask for no 2FA.
      expect(screen.getByTestId('route-error-two-factor-switch')).toHaveAttribute(
        'href',
        '/organization',
      );
      await user.click(screen.getByTestId('route-error-two-factor-set-up'));
      await waitFor(() =>
        expect(router.state.location.hash).toBe('settings/account/security'),
      );
      expect(router.state.location.searchStr).toBe('?view=team');
    });

    it('opens the clinic as soon as 2FA is set up', async () => {
      const { reset, queryClient } = renderBoundary(twoFactorRequired());
      await screen.findByTestId('route-error-two-factor-set-up');
      await waitFor(() => expect(getMfaStatusMock).toHaveBeenCalledTimes(1));
      expect(reset).not.toHaveBeenCalled();
      // Confirming the new app refreshes the 2FA read (`useConfirmMfaEnrollment`).
      getMfaStatusMock.mockResolvedValue(true);
      await queryClient.invalidateQueries({ queryKey: ['auth', 'mfa'] });
      await waitFor(() => expect(reset).toHaveBeenCalledTimes(1));
    });

    it('with 2FA already on, offers to sign in again with it', async () => {
      getMfaStatusMock.mockResolvedValue(true);
      const user = userEvent.setup();
      const { reset } = renderBoundary(twoFactorRequired());
      await user.click(await screen.findByTestId('route-error-two-factor-sign-in'));
      expect(logoutMock).toHaveBeenCalledTimes(1);
      expect(
        screen.queryByTestId('route-error-two-factor-set-up'),
      ).not.toBeInTheDocument();
      // On from the first read: nothing was just set up, so the route is not asked again.
      expect(reset).not.toHaveBeenCalled();
    });

    it('reports a sign-out that throws, and gives the button back', async () => {
      getMfaStatusMock.mockResolvedValue(true);
      const failure = new Error('storage unavailable');
      logoutMock.mockRejectedValueOnce(failure);
      const user = userEvent.setup();
      renderBoundary(twoFactorRequired());
      const signIn = await screen.findByTestId('route-error-two-factor-sign-in');
      await user.click(signIn);
      await waitFor(() =>
        expect(reportErrorMock).toHaveBeenCalledWith(failure, {
          scope: 'route-error.two-factor-sign-out',
        }),
      );
      await waitFor(() => expect(signIn).toBeEnabled());
    });

    it('leaves another 403 to the generic failure', async () => {
      renderBoundary(
        new HttpError('Forbidden', 403, '/api/v1/app/patients', 'GET', {
          error: { reason: 'missing_permission' },
        }),
      );
      expect(await screen.findByTestId('route-error-boundary')).toBeInTheDocument();
      expect(screen.queryByTestId('route-error-two-factor')).not.toBeInTheDocument();
    });

    it('has no a11y violations', async () => {
      const { container } = renderBoundary(twoFactorRequired());
      await screen.findByTestId('route-error-two-factor');
      expect(await axe(container)).toHaveNoViolations();
    });
  });
});

describe('FallbackState', () => {
  it('draws the illustration — ring, disc, tile, dots — in its tone', () => {
    render(
      <FallbackState
        tone="stone"
        icon={<svg data-testid="icon" />}
        title="Page not found"
        testId="state"
      />,
    );
    const art = screen.getByTestId('fallback-illustration');
    expect(art).toHaveAttribute('aria-hidden', 'true');
    expect(art).toHaveClass('size-24');
    const [ring, disc, tile, dot, smallDot] = Array.from(art.children);
    expect(ring).toHaveClass('border-dashed', 'rounded-full');
    expect(disc).toHaveClass('bg-tone-stone', 'rounded-full');
    expect(tile).toHaveClass('size-10', 'rounded-xl', 'text-tone-stone-foreground');
    expect(tile).toContainElement(screen.getByTestId('icon'));
    expect(dot).toHaveClass('bg-tone-stone-dot', 'size-2.5');
    expect(smallDot).toHaveClass('bg-border', 'size-1.5');
    expect(screen.getByTestId('state')).toHaveAttribute('data-tone', 'stone');
  });

  it('names the page with an h1 when it is the page, and lays out its actions', () => {
    render(
      <FallbackState
        tone="blush"
        icon={<svg />}
        headingLevel={1}
        title="Something went wrong"
        description="Reload the page."
        actions={<button type="button">Refresh</button>}
      />,
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Something went wrong' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Reload the page.')).toHaveClass('text-detail', 'max-w-80');
    expect(screen.getByRole('button', { name: 'Refresh' }).parentElement).toHaveClass(
      'flex-wrap',
      'justify-center',
    );
  });

  it('leaves out the line and the actions it is not given', () => {
    const { container } = render(
      <FallbackState tone="stone" icon={<svg />} title="Gone" />,
    );
    expect(container.querySelector('p')).toBeNull();
    expect(container.querySelector('button')).toBeNull();
  });
});
