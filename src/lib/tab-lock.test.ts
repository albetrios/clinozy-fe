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

  it('runs it at once in a browser without Web Locks', async () => {
    vi.stubGlobal('navigator', {});
    await expect(runInTabLock('a-lock', async () => 'done')).resolves.toBe('done');
  });
});
