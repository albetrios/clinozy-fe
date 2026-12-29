import { describe, expect, it, vi } from 'vitest';

import { HttpError } from './HttpError.ts';
import {
  isNotOpenToRole,
  loadFailureOf,
  queryFailure,
  unansweredFailures,
} from './load-failure.ts';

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
    expect(
      loadFailureOf({ error: failed(403, 'missing_permission'), onRetry: vi.fn() }),
    ).toEqual({ message: 'This page isn’t open to your role' });
  });

  it('reads a 403 without a reason as any failure: it is no answer of the role’s', () => {
    expect(isNotOpenToRole(failed(403))).toBe(false);
    expect(loadFailureOf({ error: failed(403), onRetry: vi.fn() })).toMatchObject({
      message: 'Could not load data.',
      onRetry: expect.any(Function) as unknown,
    });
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
    const again = {
      ...read,
      isError: false,
      isPending: true,
      error: null,
      isFetching: true,
    };
    expect(queryFailure({ ...again, refetch: vi.fn() })).toMatchObject({
      isRetrying: true,
    });
  });
});

describe('unansweredFailures', () => {
  it('counts the reads that failed and have not answered since', () => {
    expect(
      unansweredFailures(
        { isPending: true, errorUpdateCount: 2 },
        { isPending: false, errorUpdateCount: 3 },
        { isPending: true, errorUpdateCount: 0 },
      ),
    ).toBe(2);
  });
});
