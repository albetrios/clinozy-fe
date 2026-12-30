import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const token = vi.hoisted(() => ({ value: null as string | null }));
vi.mock('@/shared/auth/token.ts', () => ({ getAccessToken: () => token.value }));

import { hasUnfinishedWork } from '@/lib/unfinished-work.ts';

import { guardUnsentWork } from './guard-unsent-work.ts';
import { unsentWork } from './unsent-work.ts';

/** Whether closing the tab would ask first. */
function asksBeforeLeaving(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe('unsent work', () => {
  beforeEach(() => {
    token.value = 'a-token';
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('asks before the tab closes until every reply is answered', async () => {
    const one = Promise.withResolvers<void>();
    const two = Promise.withResolvers<void>();
    expect(asksBeforeLeaving()).toBe(false);
    guardUnsentWork(one.promise);
    guardUnsentWork(two.promise);
    one.resolve();
    await one.promise;
    expect(asksBeforeLeaving()).toBe(true);
    two.reject(new Error('refused'));
    await two.promise.catch(() => undefined);
    expect(asksBeforeLeaving()).toBe(false);
  });

  it('21-d: a photo still being sent holds an automatic update', async () => {
    const photo = Promise.withResolvers<void>();
    guardUnsentWork(photo.promise, { holdsSwitch: false });
    expect(hasUnfinishedWork()).toBe(true);
    photo.reject(new Error('refused'));
    await photo.promise.catch(() => undefined);
    expect(hasUnfinishedWork()).toBe(false);
  });

  it('never holds a signed-out screen open', async () => {
    const reply = Promise.withResolvers<void>();
    guardUnsentWork(reply.promise);
    token.value = null;
    expect(asksBeforeLeaving()).toBe(false);
    reply.resolve();
    await reply.promise;
  });

  it('waits for a reply sent during the wait too', async () => {
    const one = Promise.withResolvers<void>();
    const two = Promise.withResolvers<void>();
    guardUnsentWork(one.promise);
    const done = vi.fn();
    const settled = unsentWork.settle!(5000).then(done);
    guardUnsentWork(two.promise);
    one.resolve();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(done).not.toHaveBeenCalled();
    two.resolve();
    await settled;
    expect(done).toHaveBeenCalledOnce();
  });

  it('asks for a photo still uploading, but no switch waits for it', async () => {
    const photo = Promise.withResolvers<void>();
    guardUnsentWork(photo.promise, { holdsSwitch: false });
    expect(asksBeforeLeaving()).toBe(true);
    await unsentWork.settle!(60_000);
    expect(asksBeforeLeaving()).toBe(true);
    photo.resolve();
    await photo.promise;
    expect(asksBeforeLeaving()).toBe(false);
  });

  it('waits for what is unsent, but no longer than asked', async () => {
    vi.useFakeTimers();
    await unsentWork.settle!(1000);
    const reply = Promise.withResolvers<void>();
    guardUnsentWork(reply.promise);
    const done = vi.fn();
    void unsentWork.settle!(1000).then(done);
    await vi.advanceTimersByTimeAsync(900);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toHaveBeenCalledOnce();
    reply.resolve();
    const settled = vi.fn();
    void unsentWork.settle!(1000).then(settled);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toHaveBeenCalledOnce();
  });

  it('has nothing to wait for, not even a turn, when nothing is on its way', async () => {
    expect(unsentWork.settle?.(5_000)).toBeNull();
    const sending = Promise.withResolvers<void>();
    guardUnsentWork(sending.promise);
    expect(unsentWork.settle?.(5_000)).toBeInstanceOf(Promise);
    sending.resolve();
    await sending.promise;
  });
});
