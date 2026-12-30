import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useOpenedOnce } from './useOpenedOnce.ts';

describe('useOpenedOnce', () => {
  it('waits for what the form starts from, then stays open while that is read again', () => {
    const { result, rerender } = renderHook(({ ready }) => useOpenedOnce(ready), {
      initialProps: { ready: false },
    });
    expect(result.current).toBe(false);
    rerender({ ready: true });
    expect(result.current).toBe(true);
    rerender({ ready: false });
    expect(result.current).toBe(true);
  });

  it('waits again at the next opening', () => {
    const { result, rerender } = renderHook(
      ({ ready, session }) => useOpenedOnce(ready, session),
      { initialProps: { ready: true, session: 0 } },
    );
    expect(result.current).toBe(true);
    rerender({ ready: false, session: 1 });
    expect(result.current).toBe(false);
  });
});
