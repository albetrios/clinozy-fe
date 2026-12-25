import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { describe, expect, it, vi } from 'vitest';

import type * as LoadNamespace from '@/lib/i18n/load-namespace.ts';
import { I18N_NAMESPACES } from '@/lib/i18n/namespaces.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { renderWithProviders } from '@/tests/utils/renderWithProviders.tsx';

import { RouteErrorBoundary } from './RouteErrorBoundary.tsx';

const { failNextSettingsLoad } = vi.hoisted(() => ({
  failNextSettingsLoad: { current: false },
}));

// The 2FA screen's load (its copy, `settings`) fails once — a flaky network on the way in.
// Its own file: the loader is module-scoped, and a screen another test loaded never refetches.
vi.mock('@/lib/i18n/load-namespace.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof LoadNamespace>();
  return {
    ...actual,
    ensureNamespace: (...args: Parameters<typeof actual.ensureNamespace>) => {
      if (args[1] === I18N_NAMESPACES.settings && failNextSettingsLoad.current) {
        failNextSettingsLoad.current = false;
        return Promise.reject(new Error('Failed to fetch'));
      }
      return actual.ensureNamespace(...args);
    },
  };
});
vi.mock('@/shared/api/mfa-api.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getMfaStatus: () => Promise.resolve(false),
}));

const forbidden = new HttpError('Forbidden', 403, '/api/v1/x', 'POST', {
  error: { reason: 'mfa_required' },
});

/** The parent route's boundary: its Reload runs the route — and this boundary — again. */
function ParentRoute() {
  const [run, setRun] = useState(0);
  return (
    <ErrorBoundary
      fallbackRender={({ resetErrorBoundary }) => (
        <button
          type="button"
          data-testid="parent-reload"
          onClick={() => {
            setRun((n) => n + 1);
            resetErrorBoundary();
          }}
        >
          Reload
        </button>
      )}
    >
      <RouteErrorBoundary
        key={run}
        error={forbidden}
        reset={vi.fn()}
        info={{ componentStack: '' }}
      />
    </ErrorBoundary>
  );
}

describe('RouteErrorBoundary — the 2FA screen fails to load', () => {
  it('goes on to the parent boundary, and the boundary run again fetches the screen', async () => {
    failNextSettingsLoad.current = true;
    const user = userEvent.setup();
    const { findByTestId } = renderWithProviders(<ParentRoute />);

    await user.click(await findByTestId('parent-reload'));
    // A fresh `lazy()`, not the failure replayed for the page's life (SHELL-3).
    expect(await findByTestId('route-error-two-factor')).toBeInTheDocument();
  });
});
