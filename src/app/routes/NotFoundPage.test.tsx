import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import { APP_TITLE } from '@/lib/routes/page-head.ts';

// Link needs a router context; the page only needs an anchor here.
const navigateMock = vi.hoisted(() => vi.fn());
const lost = vi.hoisted(() => ({
  lostOrganization: vi.fn(),
  leaveLostOrganization: vi.fn(),
}));
vi.mock('@/shared/tenancy/lost-organization.ts', () => lost);
const routerHistory = vi.hoisted(() => ({ back: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...props }: React.ComponentProps<'a'> & { to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
  useRouter: () => ({ history: routerHistory }),
}));

import { HttpError } from '@/shared/errors/HttpError.ts';
import { notify } from '@/shared/notify/index.ts';

import { Component as NotFoundPage } from './NotFoundPage.tsx';

describe('NotFoundPage', () => {
  beforeEach(() => {
    navigateMock.mockReset();
    lost.lostOrganization.mockReset().mockReturnValue(null);
    lost.leaveLostOrganization.mockReset().mockResolvedValue(undefined);
    document.title = `Dashboard · ${APP_TITLE}`; // simulate a stale previous title
  });

  it('renders the 404 content with a way home', () => {
    render(<NotFoundPage />);

    expect(screen.getByTestId('not-found-page')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /go home/i })).toHaveAttribute('href', '/');
  });

  it('replaces a stale document title (guard-thrown notFound path)', () => {
    render(<NotFoundPage />);

    expect(document.title).toBe(`Page not found · ${APP_TITLE}`);
  });

  it('is the public emblem on the signed-out canvas: "Error 404" in the page heading', () => {
    render(<NotFoundPage />);

    const page = screen.getByTestId('not-found-page');
    expect(page).toHaveClass('bg-canvas');
    expect(screen.getByTestId('brand-logo')).toBeInTheDocument();
    expect(screen.getByTestId('theme-toggle')).toBeInTheDocument();
    // The e2e lane finds this heading by "404" (navigation.e2e.test.ts).
    const heading = screen.getByRole('heading', { level: 1, name: /404/ });
    expect(heading).toHaveTextContent('Error 404');
    expect(heading).toHaveTextContent('We can’t find that page');
    expect(screen.getByTestId('fallback-emblem')).toHaveAttribute(
      'data-emblem',
      'missing',
    );
    expect(screen.queryByTestId('fallback-illustration')).toBeNull();
  });

  it('offers a way back when this tab has somewhere to go back to', () => {
    window.history.pushState(null, '', '/somewhere-unknown');
    render(<NotFoundPage />);
    screen.getByTestId('not-found-back').click();
    expect(routerHistory.back).toHaveBeenCalledTimes(1);
  });

  describe('"Go home" (bug 33)', () => {
    const goHome = () => screen.getByRole('link', { name: /go home/i });

    it('is the plain link from a wrong link in a live clinic — nothing is asked', () => {
      render(<NotFoundPage />);
      // `fireEvent` answers false when the click was prevented.
      expect(fireEvent.click(goHome())).toBe(true);
      expect(lost.leaveLostOrganization).not.toHaveBeenCalled();
      expect(navigateMock).not.toHaveBeenCalled();
    });

    it('leaves a lost clinic first, then goes home', async () => {
      lost.lostOrganization.mockReturnValue({ id: 'org_gone' });
      render(<NotFoundPage />);
      expect(fireEvent.click(goHome())).toBe(false);
      expect(goHome()).toHaveAttribute('aria-busy', 'true');
      await waitFor(() => expect(navigateMock).toHaveBeenCalledWith({ to: '/' }));
      expect(lost.leaveLostOrganization).toHaveBeenCalledOnce();
      await waitFor(() => expect(goHome()).toHaveAttribute('aria-busy', 'false'));
    });

    it('stays, says so and offers Retry when there is no answer', async () => {
      const error = vi.spyOn(notify, 'error').mockReturnValue('');
      lost.lostOrganization.mockReturnValue({ id: 'org_gone' });
      lost.leaveLostOrganization.mockRejectedValueOnce(
        new HttpError('Network error', 0, '/users/me/organizations', 'GET'),
      );
      render(<NotFoundPage />);
      fireEvent.click(goHome());
      await waitFor(() => expect(error).toHaveBeenCalledOnce());
      expect(navigateMock).not.toHaveBeenCalled();
      const options = error.mock.lastCall?.[1];
      expect(options?.action?.label).toBe('Try again');
      options?.action?.onClick();
      await waitFor(() => expect(navigateMock).toHaveBeenCalledWith({ to: '/' }));
      error.mockRestore();
    });
  });

  it('has no accessibility violations', async () => {
    const { container } = render(<NotFoundPage />);
    expect(await axe(container)).toHaveNoViolations();
  });
});
