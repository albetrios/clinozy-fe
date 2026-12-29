import { afterEach, describe, expect, it, vi } from 'vitest';

import { runInTabLock } from './tab-lock.ts';

describe('runInTabLock', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('runs the work under the named Web Lock', async () => {
    const request = vi.fn((_name: string, work: () => Promise<string>) => work());
    vi.stubGlobal('navigator', { locks: { request } });
    await expect(runInTabLock('a-lock', async () => 'done')).resolves.toBe('done');
    expect(request).toHaveBeenCalledWith('a-lock', expect.any(Function));
  });

  it('bounds the wait for another tab, when asked to', async () => {
    const work = vi.fn(async () => 'done');
    // Another tab holds the lock for ever: only the signal ends the wait.
    const request = vi.fn(
      (_name: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason as Error));
        }),
    );
    vi.stubGlobal('navigator', { locks: { request } });
    await expect(runInTabLock('a-lock', work, { waitMs: 5 })).rejects.toMatchObject({
      name: 'TimeoutError',
    });
    expect(work).not.toHaveBeenCalled();
  });

  it('runs it at once in a browser without Web Locks', async () => {
    vi.stubGlobal('navigator', {});
    await expect(runInTabLock('a-lock', async () => 'done')).resolves.toBe('done');
  });
});
