import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LOW_WINDOW_QUERY, useFocusInViewOnTurn } from './record-drawer-low-window.ts';

let turn: () => void = () => undefined;
const scrollIntoView = vi.fn();
const removeEventListener = vi.fn();
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

beforeEach(() => {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: false,
    addEventListener: (_type: string, listener: () => void) => {
      if (media === LOW_WINDOW_QUERY) turn = listener;
    },
    removeEventListener,
  }));
  Element.prototype.scrollIntoView = scrollIntoView;
  document.body.innerHTML = '<div id="region"><input id="in" /></div><input id="out" />';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  document.body.innerHTML = '';
});

describe('useFocusInViewOnTurn', () => {
  it('brings the focused field back into view once the window turned low, or back', async () => {
    const region = document.getElementById('region');
    renderHook(() => useFocusInViewOnTurn({ current: region }));
    document.getElementById('in')?.focus();
    turn();
    await nextFrame();
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
    expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById('in'));
  });

  it('leaves a focus outside the region alone, and lets go on unmount', async () => {
    const region = document.getElementById('region');
    const { unmount } = renderHook(() => useFocusInViewOnTurn({ current: region }));
    document.getElementById('out')?.focus();
    turn();
    await nextFrame();
    expect(scrollIntoView).not.toHaveBeenCalled();
    unmount();
    expect(removeEventListener).toHaveBeenCalledWith('change', turn);
  });
});
