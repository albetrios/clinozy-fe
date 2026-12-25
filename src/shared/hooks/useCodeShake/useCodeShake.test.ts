import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useCodeShake } from './useCodeShake.ts';

/** One animation frame, then the whole shake. */
const FRAME_MS = 16;
const SHAKE_MS = 450;

const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('useCodeShake', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shakes from the next frame, then settles', () => {
    const { result } = renderHook(() => useCodeShake());
    expect(result.current.codeShake).toBe(false);

    act(() => result.current.startCodeShake());
    advance(FRAME_MS);
    expect(result.current.codeShake).toBe(true);
    advance(SHAKE_MS);
    expect(result.current.codeShake).toBe(false);
  });

  it('replays in full when a second refusal lands inside the first shake', () => {
    const { result } = renderHook(() => useCodeShake());
    act(() => result.current.startCodeShake());
    advance(FRAME_MS + SHAKE_MS - 50);

    // Off for a frame, so the class is taken away and put back.
    act(() => result.current.startCodeShake());
    expect(result.current.codeShake).toBe(false);
    advance(FRAME_MS);
    expect(result.current.codeShake).toBe(true);
    // The first shake's timer would have ended it here.
    advance(100);
    expect(result.current.codeShake).toBe(true);
    advance(SHAKE_MS);
    expect(result.current.codeShake).toBe(false);
  });

  it.each([
    ['before its frame', 0],
    ['while it shakes', FRAME_MS + 100],
  ])('leaves no timer behind when the screen goes %s', (_when, elapsed) => {
    const { result, unmount } = renderHook(() => useCodeShake());
    act(() => result.current.startCodeShake());
    advance(elapsed);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
