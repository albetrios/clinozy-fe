import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

import { useListLoadError } from './useListLoadError.ts';

const { notifyMock } = vi.hoisted(() => ({
  notifyMock: { error: vi.fn(), info: vi.fn() },
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: notifyMock,
  TOAST_DURATION_MS: { default: 5_200, error: 9_000 },
}));

beforeEach(() => {
  useOrganizationStore.getState().clearPermissions();
  notifyMock.error.mockReset();
  notifyMock.info.mockReset();
});

const refetch = vi.fn();
const answered = (status: number) =>
  new HttpError(
    `HTTP ${status}`,
    status,
    '/api/v1/app/tasks',
    'GET',
    status === 403 ? { error: { reason: 'missing_permission' } } : {},
  );
const DROPPED = answered(0);

/** A list read as the query hands it over, idle with `rows` unless said otherwise. */
const read = (
  rows: readonly string[] | undefined,
  state: Partial<{
    error: Error;
    errorUpdateCount: number;
    isPending: boolean;
    isFetching: boolean;
  }> = {},
) => ({
  rows,
  refetch,
  isError: state.error !== undefined,
  error: state.error ?? null,
  errorUpdateCount: state.errorUpdateCount ?? (state.error ? 1 : 0),
  isPending: state.isPending ?? false,
  isFetching: state.isFetching ?? false,
});

const render = (initialProps: ReturnType<typeof read>) =>
  renderHook((list: ReturnType<typeof read>) => useListLoadError(list, 'tasks'), {
    initialProps,
  });

const ROWS = ['Rebook Vikram', 'Recall Tanvi'];

describe('useListLoadError (KICKOFF §6.0 List error)', () => {
  it('answers the failure when nothing can be shown, and does not toast it too (bug 75)', () => {
    const { result, rerender } = render(read(undefined, { isPending: true }));
    expect(result.current).toEqual({ rows: [], failure: null });

    rerender(read(undefined, { error: answered(500) }));
    expect(result.current).toEqual({
      rows: [],
      failure: { message: 'Could not load data.', onRetry: refetch, isRetrying: false },
    });
    // Tried again, TanStack clears the error and is `pending`: to the screen it is still failed.
    const again = { errorUpdateCount: 1, isPending: true, isFetching: true };
    rerender(read(undefined, again));
    expect(result.current.failure).toMatchObject({
      message: 'Could not load data.',
      isRetrying: true,
    });
    expect(notifyMock.error).not.toHaveBeenCalled();

    rerender(read(ROWS));
    expect(result.current).toEqual({ rows: ROWS, failure: null });
  });

  it('an empty answer is an empty list, never a failure', () => {
    expect(render(read([])).result.current).toEqual({ rows: [], failure: null });
  });

  it('keeps rows on screen under one toast per failure, for 9s, with Retry', () => {
    const { result, rerender } = render(read(ROWS));
    rerender(read(ROWS, { error: DROPPED }));
    rerender(read(ROWS, { error: DROPPED }));
    expect(result.current).toEqual({ rows: ROWS, failure: null });
    expect(notifyMock.error).toHaveBeenCalledExactlyOnceWith(
      'Couldn’t load this list · connection dropped. Showing the last copy.',
      expect.objectContaining({
        id: 'list-error:tasks',
        duration: 9_000,
        action: { label: 'Retry', onClick: refetch },
      }),
    );

    // Recovered, then failed again: a new toast.
    rerender(read(ROWS));
    rerender(read(ROWS, { error: DROPPED }));
    expect(notifyMock.error).toHaveBeenCalledTimes(2);
  });

  it('blames the connection only when no answer came (bug 97)', () => {
    const { rerender } = render(read(ROWS));
    rerender(read(ROWS, { error: answered(500) }));
    expect(notifyMock.error).toHaveBeenLastCalledWith(
      'Couldn’t load this list. Showing the last copy.',
      expect.anything(),
    );
  });

  it('says a refused list is not open to the role, with no Retry (bug 97)', () => {
    const { result, rerender } = render(read(undefined, { isPending: true }));
    rerender(read(undefined, { error: answered(403) }));
    expect(result.current.failure).toEqual({
      message: 'This page isn’t open to your role',
    });

    rerender(read(ROWS));
    rerender(read(ROWS, { error: answered(403) }));
    expect(notifyMock.info).toHaveBeenCalledExactlyOnceWith(
      'This page isn’t open to your role',
      { id: 'list-error:tasks' },
    );
    expect(notifyMock.error).not.toHaveBeenCalled();
  });

  it('keeps the last copy when a new view’s first page fails', () => {
    const { result, rerender } = render(read(ROWS));
    rerender(read([], { isPending: true }));
    rerender(read([], { error: DROPPED }));
    expect(result.current).toEqual({ rows: ROWS, failure: null });
    // A read that answers, even empty, is what shows.
    rerender(read([]));
    expect(result.current.rows).toEqual([]);
  });

  it('keeps no copy of a list the role does not open, nor one read under another role (bug 45)', () => {
    const { result, rerender } = render(read(ROWS));
    rerender(read([], { error: answered(403) }));
    expect(result.current.rows).toEqual([]);
    expect(result.current.failure).not.toBeNull();

    rerender(read(ROWS));
    act(() => useOrganizationStore.getState().setPermissions(['patient:read']));
    rerender(read([], { error: DROPPED }));
    expect(result.current.rows).toEqual([]);
    expect(result.current.failure?.onRetry).toBeDefined();
  });
});
