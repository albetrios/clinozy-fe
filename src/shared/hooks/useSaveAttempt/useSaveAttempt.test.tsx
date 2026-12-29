import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { errorMock, dismissMock } = vi.hoisted(() => ({
  errorMock: vi.fn(),
  dismissMock: vi.fn(),
}));
vi.mock('@/shared/notify/index.ts', () => ({
  notify: { error: errorMock, dismiss: dismissMock },
}));

import { FRONTEND_ERROR_CODES } from '@/shared/errors/frontend-error-codes.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';

import { useSaveAttempt } from './useSaveAttempt.ts';

const answer = (status: number, error?: Record<string, unknown>) =>
  new HttpError(`HTTP ${status}`, status, '/app/payments', 'POST', error && { error });
const lost = () => answer(0);
const offline = () => answer(0, { reason: FRONTEND_ERROR_CODES.REQUEST_NOT_SENT });
const stale = () => answer(409, { reason: 'record_changed', detail: 'by usr_x' });

const render = () => renderHook(() => useSaveAttempt('save-failed'));
type View = ReturnType<typeof render>['result'];
const failWith = (view: View, error: unknown, onStale?: () => void) => {
  let said = false;
  act(() => {
    view.current.begin();
  });
  act(() => {
    said = view.current.fail(error, { retry: vi.fn(), onStale });
  });
  return said;
};

describe('useSaveAttempt', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('runs one save at a time: a second start is refused until the first ends', () => {
    const { result } = render();
    let started: boolean[] = [];
    act(() => {
      started = [result.current.begin(), result.current.begin()];
    });
    expect(started).toEqual([true, false]);
    act(() => result.current.done());
    act(() => {
      started = [result.current.begin()];
    });
    expect(started).toEqual([true]);
  });

  it('takes the old Retry away as soon as the next save starts (bug 68)', () => {
    const { result } = render();
    failWith(result, answer(503, { type: 'service_error' }));
    expect(errorMock.mock.lastCall?.[1]).toMatchObject({
      id: 'save-failed',
      action: { label: 'Retry' },
    });
    expect(dismissMock).not.toHaveBeenCalled();
    act(() => {
      result.current.begin();
    });
    expect(dismissMock).toHaveBeenCalledExactlyOnceWith('save-failed');
  });

  it('takes it away when the form closes', () => {
    const { result, unmount } = render();
    failWith(result, lost());
    unmount();
    expect(dismissMock).toHaveBeenCalledExactlyOnceWith('save-failed');
  });

  it('a save that fails after its form closed says how it ended, with no Retry', () => {
    const { result, unmount } = render();
    const attempt = result.current;
    act(() => {
      attempt.begin();
    });
    unmount();
    expect(attempt.fail(lost(), { retry: vi.fn() })).toBe(true);
    expect(errorMock).toHaveBeenCalledExactlyOnceWith(
      'The connection dropped before the answer came. Check whether it went through before you try again.',
    );
  });

  it('stays unsure over a refusal that never reached the write', () => {
    const { result } = render();
    failWith(result, lost());
    failWith(result, answer(429));
    failWith(result, offline());
    expect(result.current.saveState).toBe('unsure');
  });

  it('says "Not saved" only when that is known', () => {
    const known = render();
    failWith(known.result, offline());
    expect(known.result.current.saveState).toBe('failed');
    expect(errorMock.mock.lastCall?.[0]).toMatch(/^Couldn’t save/);

    for (const unknown of [
      lost(),
      answer(504),
      answer(409, { code: 'conflict_in_flight' }),
    ]) {
      const { result } = render();
      failWith(result, unknown);
      expect(result.current.saveState).toBe('unsure');
      expect(errorMock.mock.lastCall?.[0]).toMatch(/may already be saved/);
    }
  });

  it('stays unsure when a later try never left: it proves nothing about the first', () => {
    const { result } = render();
    failWith(result, lost());
    failWith(result, offline());
    expect(result.current.saveState).toBe('unsure');
  });

  it('says so when the first save had landed after all (bug 4)', () => {
    const { result } = render();
    failWith(result, lost());
    expect(failWith(result, answer(422, { code: 'idempotency_key_reuse' }))).toBe(true);
    expect(result.current.saveState).toBe('landed');
    expect(errorMock.mock.lastCall?.[0]).toMatch(/^Your first save already reached/);
  });

  it('leaves a plain refusal to the form', () => {
    const { result } = render();
    expect(failWith(result, answer(400, { detail: 'Too long' }))).toBe(false);
    expect(result.current.saveState).toBe('idle');
    expect(errorMock).not.toHaveBeenCalled();
  });

  it('blames nobody for a change that may be this form’s own earlier try', () => {
    const onStale = vi.fn();
    const first = render();
    failWith(first.result, stale(), onStale);
    expect(errorMock.mock.lastCall?.[0]).toMatch(/^Someone else saved this/);

    const { result } = render();
    failWith(result, lost());
    failWith(result, stale(), onStale);
    const [message, options] = errorMock.mock.lastCall ?? [];
    expect(message).toMatch(/maybe by your own earlier save/);
    options.action.onClick();
    expect(onStale).toHaveBeenCalledOnce();
  });

  it('puts everything back with the draft', () => {
    const { result } = render();
    failWith(result, lost());
    act(() => result.current.reset());
    expect(result.current.saveState).toBe('idle');
    expect(dismissMock).toHaveBeenCalledWith('save-failed');
  });

  it('words someone else’s change as the form does, before and after a failed try of its own', () => {
    const conflictWords = {
      changed: 'Their changes come in',
      sinceTry: 'Maybe your own',
      landed: 'The first went through',
    };
    const { result } = render();
    const failStale = () => {
      act(() => {
        result.current.begin();
      });
      act(() => {
        result.current.fail(stale(), { retry: vi.fn(), onStale: vi.fn(), conflictWords });
      });
    };
    failStale();
    expect(errorMock.mock.lastCall).toEqual([
      'Their changes come in',
      expect.objectContaining({
        id: 'save-failed',
        action: expect.objectContaining({ label: 'Reload' }),
      }),
    ]);
    failWith(result, lost());
    failStale();
    expect(errorMock.mock.lastCall?.[0]).toBe('Maybe your own');
    act(() => {
      result.current.begin();
    });
    act(() => {
      const landed = answer(422, { code: 'idempotency_key_reuse' });
      result.current.fail(landed, { retry: vi.fn(), conflictWords });
    });
    expect(errorMock.mock.lastCall?.[0]).toBe('The first went through');
    // A form without its own words keeps the shared ones.
    failWith(result, stale(), vi.fn());
    expect(errorMock.mock.lastCall?.[0]).toMatch(/make your changes again/);
  });
});
