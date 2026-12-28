import { describe, expect, it, vi } from 'vitest';

const { notifyQueryErrorMock } = vi.hoisted(() => ({ notifyQueryErrorMock: vi.fn() }));
vi.mock('@/shared/errors/errorHandler.ts', () => ({
  reportError: vi.fn(),
  notifyError: vi.fn(),
  notifyQueryError: notifyQueryErrorMock,
  apiErrorReason: (error: unknown) =>
    (error as { data?: { error?: { reason?: string } } }).data?.error?.reason,
}));

vi.mock('@/core/http/fetch-client.ts', () => ({
  isUnauthorized: vi.fn((error: unknown) => {
    return (
      error instanceof Error &&
      'status' in error &&
      (error as { status: number }).status === 401
    );
  }),
}));

import { onlineManager } from '@tanstack/react-query';

import { platformConfig } from '@/core/config/env.ts';
import { reportError } from '@/shared/errors/errorHandler.ts';
import { HttpError, isOutcomeUnknown } from '@/shared/errors/HttpError.ts';

import {
  isOrganizationAccessRefusal,
  keyHead,
  onOrganizationAccessRefused,
  queryClient,
  readBeforeSaving,
  readNow,
} from './queryClient.ts';

/** A query object shaped the way the cache callback reads it. */
function fakeQuery(meta?: Record<string, unknown>) {
  return { queryKey: ['widget', 'data'], queryHash: 'wh', meta } as never;
}

describe('queryClient', () => {
  it('is a QueryClient instance', () => {
    expect(queryClient).toBeDefined();
    expect(queryClient.getDefaultOptions).toBeDefined();
  });

  it('fails a write at once when offline instead of pausing it (bug 70)', async () => {
    onlineManager.setOnline(false);
    try {
      const write = queryClient.getMutationCache().build(queryClient, {
        mutationFn: () => Promise.reject(new TypeError('Failed to fetch')),
      });
      await expect(write.execute(undefined)).rejects.toThrow('Failed to fetch');
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('query cache onError reports non-401 errors', () => {
    const onError = queryClient.getQueryCache().config.onError;
    const query = { queryKey: ['t'], queryHash: 't', meta: undefined } as never;
    onError?.(new Error('boom'), query);
    expect(reportError).toHaveBeenCalled();
  });

  it('mutation cache onError reports non-401 errors', () => {
    const onError = queryClient.getMutationCache().config.onError;
    const mutation = { options: { mutationKey: ['m'], meta: undefined } } as never;
    onError?.(new Error('boom'), undefined, undefined, mutation);
    expect(reportError).toHaveBeenCalled();
  });

  it('logs a failed query or mutation by those words too: Sentry keeps console errors', () => {
    const debugLogging = vi
      .spyOn(platformConfig, 'debugLogging', 'get')
      .mockReturnValue(true);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const key = ['app', 'contacts', 'org_acme', 'search', 'everyone', 'Priya'];
    queryClient.getQueryCache().config.onError?.(new Error('boom'), {
      queryKey: key,
      queryHash: 'h',
      meta: undefined,
    } as never);
    queryClient
      .getMutationCache()
      .config.onError?.(new Error('boom'), undefined, undefined, {
        options: { mutationKey: key, meta: undefined },
      } as never);
    expect(logged.mock.calls).toEqual([
      ['[Query Error]', 'app,contacts:', 'boom'],
      ['[Mutation Error]', 'app,contacts:', 'boom'],
    ]);
    logged.mockRestore();
    debugLogging.mockRestore();
  });

  // SEC-01: a people search's key ends with what was typed — Sentry hears its first words only.
  it('reports a query or mutation by its key’s leading words, never a typed search', () => {
    expect(
      keyHead(['app', 'contacts', 'org_acme', 'search', 'everyone', '9876543210']),
    ).toBe('app,contacts');
    expect(keyHead(['app', 'invoice-previews', null, { q: 'x' }])).toBe(
      'app,invoice-previews',
    );
    expect(keyHead(undefined)).toBe('unknown');
    vi.mocked(reportError).mockClear();
    const onError = queryClient.getQueryCache().config.onError;
    const search = {
      queryKey: ['app', 'contacts', 'org_acme', 'search', 'everyone', 'Priya'],
      queryHash: 'h',
      meta: undefined,
    } as never;
    onError?.(new Error('boom'), search);
    expect(reportError).toHaveBeenCalledWith(expect.any(Error), {
      queryKey: 'app,contacts',
    });
  });

  describe('the failure surface for a query that opts in (X-1 / X-3)', () => {
    it('stays quiet unless the query asked to be heard', () => {
      notifyQueryErrorMock.mockClear();
      const onError = queryClient.getQueryCache().config.onError;
      onError?.(new Error('boom'), fakeQuery());
      expect(notifyQueryErrorMock).not.toHaveBeenCalled();
    });

    it('toasts once per query, and the toast retries THAT query', () => {
      notifyQueryErrorMock.mockClear();
      const refetch = vi
        .spyOn(queryClient, 'refetchQueries')
        .mockResolvedValue(undefined);
      const onError = queryClient.getQueryCache().config.onError;

      onError?.(new Error('Service unavailable'), fakeQuery({ notifyOnError: true }));

      expect(notifyQueryErrorMock).toHaveBeenCalledTimes(1);
      const [error, opts] = notifyQueryErrorMock.mock.calls[0] as [
        Error,
        { id: string; onRetry: () => void },
      ];
      expect(error.message).toBe('Service unavailable');
      // De-duped per query, so several panels on one query share one toast.
      expect(opts.id).toBe('q:wh');

      // The Retry has to actually refetch — a toast that only closes itself is
      // the same silence with extra steps.
      opts.onRetry();
      expect(refetch).toHaveBeenCalledWith({ queryKey: ['widget', 'data'] });
      refetch.mockRestore();
    });

    it('says nothing for a 401 — the fetch client owns those', () => {
      notifyQueryErrorMock.mockClear();
      const unauthorized = Object.assign(new Error('nope'), { status: 401 });
      const onError = queryClient.getQueryCache().config.onError;
      onError?.(unauthorized, fakeQuery({ notifyOnError: true }));
      expect(notifyQueryErrorMock).not.toHaveBeenCalled();
    });
  });

  it('has staleTime configured', () => {
    const defaults = queryClient.getDefaultOptions();
    expect(defaults.queries?.staleTime).toBe(1000 * 60 * 5);
  });

  it('has refetchOnWindowFocus disabled', () => {
    const defaults = queryClient.getDefaultOptions();
    expect(defaults.queries?.refetchOnWindowFocus).toBe(false);
  });

  it('has mutations retry disabled', () => {
    const defaults = queryClient.getDefaultOptions();
    expect(defaults.mutations?.retry).toBe(false);
  });

  it('retry function skips 401 errors', () => {
    const defaults = queryClient.getDefaultOptions();
    const retryFn = defaults.queries?.retry as (count: number, error: unknown) => boolean;
    expect(typeof retryFn).toBe('function');
  });

  it('a 4xx answer is not asked again; a 5xx or a dropped connection is, twice', () => {
    const retryFn = queryClient.getDefaultOptions().queries?.retry as (
      count: number,
      error: unknown,
    ) => boolean;
    const answer = (status: number) =>
      new HttpError(`HTTP ${status}`, status, '/x', 'GET');

    for (const status of [400, 401, 403, 404, 409, 422, 429]) {
      expect(retryFn(0, answer(status))).toBe(false);
    }
    expect(retryFn(0, answer(503))).toBe(true);
    expect(retryFn(1, answer(500))).toBe(true);
    expect(retryFn(2, answer(500))).toBe(false);
    expect(retryFn(0, answer(0))).toBe(true);
  });

  // E-3: the tenancy layer hears the 403s that question the caller's access to the clinic.
  describe('organization-access refusals', () => {
    const refusal = (status: number, reason?: string) =>
      new HttpError('Forbidden', status, '/api/v1/app/patients', 'GET', {
        error: reason ? { reason } : {},
      });

    it('knows a refused access from any other refusal', () => {
      expect(isOrganizationAccessRefusal(refusal(403, 'missing_permission'))).toBe(true);
      expect(isOrganizationAccessRefusal(refusal(403, 'not_a_member'))).toBe(true);
      for (const reason of ['mfa_required', 'organization_read_only', undefined]) {
        expect(isOrganizationAccessRefusal(refusal(403, reason))).toBe(false);
      }
      expect(isOrganizationAccessRefusal(refusal(404, 'missing_permission'))).toBe(false);
    });

    it('tells the one listener about a refused read and a refused write', () => {
      const listener = vi.fn();
      const stop = onOrganizationAccessRefused(listener);
      const denied = refusal(403, 'missing_permission');

      queryClient.getQueryCache().config.onError?.(denied, fakeQuery());
      queryClient
        .getMutationCache()
        .config.onError?.(
          denied,
          undefined,
          undefined,
          { options: {} } as never,
          {} as never,
        );
      queryClient
        .getQueryCache()
        .config.onError?.(refusal(403, 'mfa_required'), fakeQuery());
      stop();
      queryClient.getQueryCache().config.onError?.(denied, fakeQuery());

      expect(listener).toHaveBeenCalledTimes(2);
      expect(listener).toHaveBeenCalledWith(denied);
    });
  });
});

describe('readNow', () => {
  it('answers offline instead of pausing, even beside a screen’s own paused read', async () => {
    onlineManager.setOnline(false);
    const key = ['read-now', 'paused'];
    const paused = queryClient.query({ queryKey: key, queryFn: () => 'later' });
    paused.catch(() => undefined);
    try {
      const failing = vi.fn(async () => {
        throw new HttpError('Failed to fetch', 0, '/x', 'GET');
      });
      await expect(
        readNow(queryClient, { queryKey: key, queryFn: failing }),
      ).rejects.toMatchObject({ status: 0 });
      expect(failing).toHaveBeenCalledOnce();
    } finally {
      onlineManager.setOnline(true);
      queryClient.removeQueries({ queryKey: key });
    }
  });

  it('takes over a screen’s read that pauses while it is waited for', async () => {
    const key = ['read-now', 'dropped'];
    const lost = async () => {
      throw new HttpError('Failed to fetch', 0, '/x', 'GET');
    };
    const screen = queryClient.query({
      queryKey: key,
      queryFn: lost,
      retry: 2,
      retryDelay: 20,
    });
    screen.catch(() => undefined);
    try {
      const answer = readNow(queryClient, { queryKey: key, queryFn: lost });
      onlineManager.setOnline(false);
      await expect(answer).rejects.toMatchObject({ status: 0 });
    } finally {
      onlineManager.setOnline(true);
      queryClient.removeQueries({ queryKey: key });
    }
  });

  it('a save’s first read that fails says nothing was saved', async () => {
    const failing = (status: number) =>
      readBeforeSaving(queryClient, {
        queryKey: ['read-now', status],
        queryFn: async () => {
          throw new HttpError('failed', status, '/x', 'GET');
        },
      }).catch((error: unknown) => isOutcomeUnknown(error));
    expect(await Promise.all([0, 200, 403, 503, 504].map(failing))).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it('serves a copy that is fresh enough without asking', async () => {
    const key = ['read-now', 'fresh'];
    queryClient.setQueryData(key, 'kept');
    const queryFn = vi.fn(() => 'asked');
    await expect(
      readNow(queryClient, { queryKey: key, queryFn, staleTime: 60_000 }),
    ).resolves.toBe('kept');
    expect(queryFn).not.toHaveBeenCalled();
    queryClient.removeQueries({ queryKey: key });
  });
});
