import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getDesktopPermission,
  isDesktopSupported,
  isTabLookedAt,
  requestDesktopPermission,
  showDesktopNotification,
  subscribeDesktopPermission,
} from './desktop.ts';

const ctorSpy = vi.fn();
const requestSpy = vi.fn();
const closeSpy = vi.fn();
const permissionState = { value: 'default' as NotificationPermission };

class FakeNotification {
  static readonly requestPermission = requestSpy;
  static get permission(): NotificationPermission {
    return permissionState.value;
  }
  onclick: (() => void) | null = null;
  close = closeSpy;
  constructor(title: string, options?: unknown) {
    ctorSpy(title, options);
    raised.push(this);
  }
}

/** The messages raised in one test, newest last. */
const raised: FakeNotification[] = [];

/** The browser this test runs in. */
function openIn(userAgent: string, maxTouchPoints = 0) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
  Object.defineProperty(navigator, 'maxTouchPoints', {
    value: maxTouchPoints,
    configurable: true,
  });
}

const focusState = { value: true };

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', {
    value: state,
    configurable: true,
  });
}

beforeEach(() => {
  ctorSpy.mockReset();
  requestSpy.mockReset();
  requestSpy.mockResolvedValue('granted');
  permissionState.value = 'default';
  vi.stubGlobal('Notification', FakeNotification);
  setVisibility('visible');
  raised.length = 0;
  closeSpy.mockReset();
  focusState.value = true;
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focusState.value);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'maxTouchPoints');
});

describe('desktop notifications', () => {
  it('reports support and current permission', () => {
    expect(isDesktopSupported()).toBe(true);
    expect(getDesktopPermission()).toBe('default');
  });

  it('reports unsupported when the API is absent', () => {
    vi.stubGlobal('Notification', undefined);
    expect(isDesktopSupported()).toBe(false);
    expect(getDesktopPermission()).toBe('unsupported');
  });

  it('requests permission only when undecided', async () => {
    permissionState.value = 'default';
    await expect(requestDesktopPermission()).resolves.toBe('granted');
    expect(requestSpy).toHaveBeenCalledTimes(1);
  });

  it('short-circuits without re-prompting when already granted', async () => {
    permissionState.value = 'granted';
    await expect(requestDesktopPermission()).resolves.toBe('granted');
    expect(requestSpy).not.toHaveBeenCalled();
  });

  it('resolves unsupported without throwing when the API is absent', async () => {
    vi.stubGlobal('Notification', undefined);
    await expect(requestDesktopPermission()).resolves.toBe('unsupported');
  });

  it('tells who reads the permission live once the prompt is answered, and on focus', async () => {
    const onChange = vi.fn();
    const stop = subscribeDesktopPermission(onChange);
    await requestDesktopPermission();
    expect(onChange).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('focus'));
    expect(onChange).toHaveBeenCalledTimes(2);
    stop();
    await requestDesktopPermission();
    window.dispatchEvent(new Event('focus'));
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  // Their browsers offer the API and refuse the message: Chrome on Android throws.
  it.each([
    ['an Android phone', 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/143', 5],
    ['an iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', 5],
    ['an iPad', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 5],
  ])('is unsupported on %s', (_device, userAgent, touchPoints) => {
    openIn(userAgent, touchPoints);
    expect(getDesktopPermission()).toBe('unsupported');
  });

  it.each([
    ['a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 0],
    ['a Windows laptop with a touch screen', 'Mozilla/5.0 (Windows NT 10.0)', 10],
  ])('is supported on %s', (_device, userAgent, touchPoints) => {
    openIn(userAgent, touchPoints);
    expect(isDesktopSupported()).toBe(true);
  });

  it('does not raise when permission is not granted', () => {
    setVisibility('hidden');
    expect(showDesktopNotification({ title: 'Hi' })).toBe(false);
    expect(ctorSpy).not.toHaveBeenCalled();
  });

  it('does not raise while the person looks at this tab', () => {
    permissionState.value = 'granted';
    expect(isTabLookedAt()).toBe(true);
    expect(showDesktopNotification({ title: 'Hi' })).toBe(false);
    expect(ctorSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['the tab is in the background', 'hidden' as const, false],
    // Bug 42: a window behind another one stays "visible".
    ['the person works in another window', 'visible' as const, false],
  ])('raises when %s', (_where, visibility, hasFocus) => {
    permissionState.value = 'granted';
    setVisibility(visibility);
    focusState.value = hasFocus;
    expect(showDesktopNotification({ title: 'Hi', body: 'There', tag: 'ntf_a' })).toBe(
      true,
    );
    expect(ctorSpy).toHaveBeenCalledExactlyOnceWith('Hi', {
      body: 'There',
      tag: 'ntf_a',
      icon: '/pwa-192x192.png',
    });
  });

  it('brings the window forward and opens the notice on a click', () => {
    permissionState.value = 'granted';
    setVisibility('hidden');
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    const onOpen = vi.fn();
    showDesktopNotification({ title: 'Hi', onOpen });
    expect(onOpen).not.toHaveBeenCalled();
    raised[0]?.onclick?.();
    expect(focus).toHaveBeenCalled();
    expect(closeSpy).toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('answers false when the browser refuses the message after all', () => {
    permissionState.value = 'granted';
    setVisibility('hidden');
    ctorSpy.mockImplementation(() => {
      throw new TypeError('Illegal constructor');
    });
    expect(showDesktopNotification({ title: 'Hi' })).toBe(false);
  });
});
