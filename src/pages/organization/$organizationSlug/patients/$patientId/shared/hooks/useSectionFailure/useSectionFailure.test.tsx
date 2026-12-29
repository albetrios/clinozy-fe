import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';
import { notify } from '@/shared/notify/index.ts';

import { useSectionFailure } from './useSectionFailure.ts';

vi.mock('@/shared/notify/index.ts', () => ({
  notify: { error: vi.fn(), info: vi.fn() },
  TOAST_DURATION_MS: { default: 5_200, error: 9_000 },
}));

const refetch = vi.fn();
const answered = { isError: false, isPending: false, isFetching: false, refetch };
const failed = { ...answered, isError: true, error: new Error('connection dropped') };

const LIST = 'patient-visits:pat_test';

beforeEach(() => vi.resetAllMocks());

describe('useSectionFailure', () => {
  it('is nothing for a read that answered, empty or not', () => {
    for (const hasRows of [true, false]) {
      const { result } = renderHook(() =>
        useSectionFailure(answered, { hasRows, listId: LIST }),
      );
      expect(result.current).toBeNull();
    }
    expect(notify.error).not.toHaveBeenCalled();
  });

  it('answers why a read with nothing on screen failed, and reads it again — no toast', () => {
    const { result } = renderHook(() =>
      useSectionFailure(failed, { hasRows: false, listId: LIST }),
    );
    expect(result.current?.message).toBe('Could not load data.');
    result.current?.onRetry?.();
    expect(refetch).toHaveBeenCalledOnce();
    expect(notify.error).not.toHaveBeenCalled();
  });

  it('says a refused read is not open to the role, with nothing to try again', () => {
    const error = new HttpError('HTTP 403', 403, '/api/v1/app/appointments', 'GET', {
      error: { reason: 'missing_permission' },
    });
    const { result } = renderHook(() =>
      useSectionFailure({ ...failed, error }, { hasRows: false, listId: LIST }),
    );
    expect(result.current).toEqual({ message: 'This page isn’t open to your role' });
  });

  it('toasts once, under the list’s id, over what is already on screen', () => {
    const { result, rerender } = renderHook(() =>
      useSectionFailure(failed, { hasRows: true, listId: LIST }),
    );
    rerender();
    expect(result.current).toBeNull();
    expect(notify.error).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      expect.objectContaining({ id: `list-error:${LIST}` }),
    );
  });

  it('never shows one patient’s read for another’s that failed', () => {
    const { result, rerender } = renderHook(
      ({ patient, read, hasRows }) =>
        useSectionFailure(read, { hasRows, listId: `patient-visits:${patient}` }),
      {
        initialProps: {
          patient: 'pat_first',
          read: answered as typeof failed | typeof answered,
          hasRows: true,
        },
      },
    );
    rerender({ patient: 'pat_second', read: failed, hasRows: false });
    expect(result.current?.message).toBe('Could not load data.');
  });
});
