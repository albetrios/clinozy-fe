import { describe, expect, it, vi } from 'vitest';

import { HttpError } from './HttpError.ts';
import { isNotOpenToRole, loadFailureOf, queryFailure } from './load-failure.ts';

const failed = (status: number, reason?: string, detail?: string) =>
  new HttpError(`HTTP ${status}`, status, '/api/v1/app/medicines', 'GET', {
    error: { reason, detail },
  });

describe('loadFailureOf', () => {
  it('offers to read again after a server failure or a dropped connection', () => {
    const onRetry = vi.fn();
    for (const error of [failed(500), failed(0), new Error('down')]) {
      expect(loadFailureOf({ error, onRetry, isRetrying: true })).toEqual({
        message: 'Could not load data.',
        onRetry,
        isRetrying: true,
      });
    }
  });

  it('says a refused read is not open to the role, with nothing to try again (bug 97)', () => {
    for (const reason of [undefined, 'missing_permission']) {
      expect(loadFailureOf({ error: failed(403, reason), onRetry: vi.fn() })).toEqual({
        message: 'This page isn’t open to your role',
      });
    }
  });

  it('keeps the server’s words for a 403 that asks for something else', () => {
    const error = failed(403, 'mfa_required', 'Set up two-factor sign-in first');
    expect(isNotOpenToRole(error)).toBe(false);
    expect(loadFailureOf({ error, onRetry: vi.fn() })).toEqual({
      message: 'Set up two-factor sign-in first',
    });
  });
});

describe('queryFailure', () => {
  const read = {
    data: undefined,
    isError: true,
    error: failed(500),
    isFetching: false,
    errorUpdateCount: 1,
  };

  it('answers for a failed read with nothing to show, and reads it again', () => {
    const refetch = vi.fn();
    queryFailure({ ...read, refetch })?.onRetry?.();
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('is null while a read keeps its last copy, or has not failed', () => {
    expect(queryFailure({ ...read, data: [], refetch: vi.fn() })).toBeNull();
    expect(
      queryFailure({ ...read, isError: false, errorUpdateCount: 0, refetch: vi.fn() }),
    ).toBeNull();
  });

  it('stays a failure, retrying, while the read is tried again', () => {
    const again = { ...read, isError: false, error: null, isFetching: true };
    expect(queryFailure({ ...again, refetch: vi.fn() })).toMatchObject({
      isRetrying: true,
    });
  });
});
