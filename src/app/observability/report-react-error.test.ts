import * as Sentry from '@sentry/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { platformConfig } from '@/core/config/env.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { reportReactError } from './report-react-error.ts';

const scope = { setUser: vi.fn(), setTag: vi.fn() };

vi.mock('@sentry/react', () => ({
  withScope: vi.fn((callback: (target: typeof scope) => void) => callback(scope)),
  captureReactException: vi.fn(),
}));

type MutableConfig = { sentryDsn: string | undefined };
const config = platformConfig as unknown as MutableConfig;

describe('reportReactError', () => {
  const originalDsn = config.sentryDsn;

  beforeEach(() => {
    vi.resetAllMocks();
    useOrganizationStore.getState().clearOrganization();
  });

  afterEach(() => {
    config.sentryDsn = originalDsn;
  });

  it('reports nothing without a DSN', async () => {
    config.sentryDsn = undefined;
    reportReactError(new Error('boom'), { componentStack: 'at App' });
    await vi.dynamicImportSettled();
    expect(Sentry.captureReactException).not.toHaveBeenCalled();
  });

  it('captures the error with its component stack when a DSN is configured', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    const error = new Error('boom');
    reportReactError(error, { componentStack: 'at App' });
    await vi.waitFor(() => expect(Sentry.captureReactException).toHaveBeenCalledTimes(1));
    expect(Sentry.captureReactException).toHaveBeenCalledWith(error, {
      componentStack: 'at App',
    });
  });

  it('tags the report with the active organization', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    useOrganizationStore.getState().setOrganization('org_abc', 'acme');
    reportReactError(new Error('boom'), {});
    await vi.waitFor(() => expect(Sentry.captureReactException).toHaveBeenCalledTimes(1));
    expect(scope.setTag).toHaveBeenCalledWith('organization_id', 'org_abc');
    expect(scope.setTag).toHaveBeenCalledWith('organization_slug', 'acme');
    expect(Sentry.captureReactException).toHaveBeenCalledWith(expect.any(Error), {
      componentStack: '',
    });
  });
});
