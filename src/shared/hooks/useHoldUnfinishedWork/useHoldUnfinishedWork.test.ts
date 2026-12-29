import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { hasUnfinishedWork } from '@/lib/unfinished-work.ts';

import { useHoldUnfinishedWork } from './useHoldUnfinishedWork.ts';

describe('useHoldUnfinishedWork', () => {
  it('holds while active, and lets go when it ends or the screen leaves', () => {
    const { rerender, unmount } = renderHook(
      ({ active }) => useHoldUnfinishedWork(active),
      { initialProps: { active: false } },
    );
    expect(hasUnfinishedWork()).toBe(false);
    rerender({ active: true });
    expect(hasUnfinishedWork()).toBe(true);
    rerender({ active: false });
    expect(hasUnfinishedWork()).toBe(false);
    rerender({ active: true });
    unmount();
    expect(hasUnfinishedWork()).toBe(false);
  });
});
