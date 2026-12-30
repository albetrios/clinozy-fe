import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { notify } from '@/shared/notify/index.ts';

import { type CreateRefusalOptions, useCreateRefusal } from './useCreateRefusal.ts';

vi.mock('@/shared/notify/index.ts', () => ({
  notify: { info: vi.fn(), warning: vi.fn() },
}));

const close = vi.fn();
const PATH = '/leads/create';

function open(options: Partial<CreateRefusalOptions> = {}) {
  return renderHook((props: CreateRefusalOptions) => useCreateRefusal(props), {
    initialProps: { path: PATH, allowed: true, close, ...options },
  });
}

describe('useCreateRefusal', () => {
  beforeEach(() => vi.resetAllMocks());

  it('sends a member without the right back, once per link', () => {
    const { result, rerender } = open({ allowed: undefined });
    expect(result.current).toBe(false);
    rerender({ path: PATH, allowed: false, close });
    rerender({ path: PATH, allowed: false, close: () => close() });
    expect(result.current).toBe(true);
    expect(close).toHaveBeenCalledOnce();
    expect(notify.info).toHaveBeenCalledOnce();
    expect(notify.warning).not.toHaveBeenCalled();
  });

  it('keeps an open form when the right is taken away, and says so once', () => {
    const { result, rerender } = open();
    rerender({ path: PATH, allowed: false, close });
    rerender({ path: PATH, allowed: false, close });
    expect(result.current).toBe(false);
    expect(close).not.toHaveBeenCalled();
    expect(notify.warning).toHaveBeenCalledOnce();
  });

  it('refuses the next opening after the right is gone', () => {
    const { result, rerender } = open();
    rerender({ path: PATH, allowed: false, close });
    rerender({ path: null, allowed: false, close });
    rerender({ path: PATH, allowed: false, close });
    expect(result.current).toBe(true);
    expect(close).toHaveBeenCalledOnce();
  });

  it('leaves the words to a form that has its own', () => {
    const { result, rerender } = open({ saysLost: false });
    rerender({ path: PATH, allowed: false, close, saysLost: false });
    expect(result.current).toBe(false);
    expect(notify.warning).not.toHaveBeenCalled();
  });
});
