import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { requestDesktopPermission } from '@/shared/notifications/desktop.ts';

import { useDesktopPermission } from './useDesktopPermission.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useDesktopPermission', () => {
  it('follows the answer to the browser’s prompt', async () => {
    const browser = {
      permission: 'default',
      requestPermission: async () => {
        browser.permission = 'granted';
        return 'granted';
      },
    };
    vi.stubGlobal('Notification', browser);
    const { result } = renderHook(() => useDesktopPermission());
    expect(result.current).toBe('default');
    await act(async () => {
      await requestDesktopPermission();
    });
    expect(result.current).toBe('granted');
  });
});
