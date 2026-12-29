import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useSingleFlight } from './useSingleFlight.ts';

/** An action the test finishes itself. */
function controlled() {
  const settle = { ok: () => {}, fail: () => {} };
  const action = vi.fn(
    () =>
      new Promise<void>((resolve, reject) => {
        settle.ok = resolve;
        settle.fail = () => reject(new Error('refused'));
      }),
  );
  return { action, settle };
}

describe('useSingleFlight (bug 95)', () => {
  it('drops a second press while the first runs, and takes one again after', async () => {
    const { result } = renderHook(() => useSingleFlight());
    const { action, settle } = controlled();
    void result.current('row', action);
    void result.current('row', action);
    expect(action).toHaveBeenCalledTimes(1);
    settle.ok();
    await vi.waitFor(() => {
      void result.current('row', action);
      expect(action).toHaveBeenCalledTimes(2);
    });
  });

  it('a failure frees its key; another key never waits', async () => {
    const { result } = renderHook(() => useSingleFlight());
    const { action, settle } = controlled();
    const other = vi.fn(() => Promise.resolve());
    void result.current('one', action);
    void result.current('two', other);
    expect(other).toHaveBeenCalledTimes(1);
    settle.fail();
    await vi.waitFor(() => {
      void result.current('one', action);
      expect(action).toHaveBeenCalledTimes(2);
    });
  });
});
