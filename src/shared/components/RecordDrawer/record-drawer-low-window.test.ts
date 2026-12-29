import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LOW_WINDOW_QUERY, useKeepPlaceOnTurn } from './record-drawer-low-window.ts';

let turn: () => void = () => undefined;
let low = false;
const scrollIntoView = vi.fn();
const removeEventListener = vi.fn();
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

beforeEach(() => {
  low = false;
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    get matches() {
      return low;
    },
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

describe('useKeepPlaceOnTurn', () => {
  it('brings the focused field back into view once the window turned low, or back', async () => {
    const region = document.getElementById('region');
    renderHook(() => useKeepPlaceOnTurn({ current: region }));
    document.getElementById('in')?.focus();
    turn();
    await nextFrame();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById('in'));
  });

  it('25-a: goes as far down as before when nothing is focused', async () => {
    const region = document.getElementById('region') as HTMLElement;
    region.innerHTML = '<div id="body"></div>';
    const body = document.getElementById('body') as HTMLElement;
    const size = (element: HTMLElement, scrollHeight: number, clientHeight: number) => {
      Object.defineProperty(element, 'scrollHeight', {
        configurable: true,
        value: scrollHeight,
      });
      Object.defineProperty(element, 'clientHeight', {
        configurable: true,
        value: clientHeight,
      });
    };
    size(body, 600, 400);
    size(region, 400, 400);
    renderHook(() => useKeepPlaceOnTurn({ current: region }));
    body.scrollTop = 200;
    body.dispatchEvent(new Event('scroll'));
    // Low: the region scrolls instead of the body.
    size(body, 600, 600);
    size(region, 700, 200);
    low = true;
    // The browser moves the new scroller before the turn is heard.
    region.scrollTop = 40;
    region.dispatchEvent(new Event('scroll'));
    turn();
    await nextFrame();
    expect(region.scrollTop).toBe(500);
    // Turned across `md`: the fields are laid out anew a frame later.
    size(region, 900, 200);
    await nextFrame();
    expect(region.scrollTop).toBe(700);
    // A swipe right after the turn is the person's: nothing pulls it back.
    document.body.dispatchEvent(new Event('touchstart', { bubbles: true }));
    region.scrollTop = 10;
    await nextFrame();
    expect(region.scrollTop).toBe(10);
  });

  it('leaves a focus outside the region alone, and lets go on unmount', async () => {
    const region = document.getElementById('region');
    const { unmount } = renderHook(() => useKeepPlaceOnTurn({ current: region }));
    document.getElementById('out')?.focus();
    turn();
    await nextFrame();
    expect(scrollIntoView).not.toHaveBeenCalled();
    unmount();
    expect(removeEventListener).toHaveBeenCalledWith('change', turn);
  });
});
