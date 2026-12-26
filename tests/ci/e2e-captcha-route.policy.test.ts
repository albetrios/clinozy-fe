import type { Page } from '@playwright/test';
import { describe, expect, it, vi } from 'vitest';

import {
  installE2eCaptchaHeadersOnAuthApi,
  loadCachedE2eAuthHeaders,
} from '@/tests/utils/e2e-captcha.ts';

type Handler = (route: unknown) => Promise<void>;

// `route.continue()` sends the request to the network at once, so a mock a spec registered before
// the captcha helper on the same auth path never answered. `route.fallback()` lets it.
describe('e2e captcha route', () => {
  async function run(method: string) {
    let handler: Handler | undefined;
    const page = {
      route: async (_pattern: string, registered: Handler) => {
        handler = registered;
      },
    };
    await installE2eCaptchaHeadersOnAuthApi(page as unknown as Page);
    const route = {
      request: () => ({ method: () => method, headers: () => ({ accept: 'x' }) }),
      continue: vi.fn(),
      fallback: vi.fn(),
    };
    await handler?.(route);
    return route;
  }

  it('hands a POST, captcha headers added, to the next matching route', async () => {
    const route = await run('POST');
    expect(route.continue).not.toHaveBeenCalled();
    expect(route.fallback).toHaveBeenCalledWith({
      headers: { accept: 'x', ...loadCachedE2eAuthHeaders() },
    });
    expect(Object.keys(loadCachedE2eAuthHeaders())).not.toHaveLength(0);
  });

  it('hands every other method on unchanged', async () => {
    const route = await run('GET');
    expect(route.continue).not.toHaveBeenCalled();
    expect(route.fallback).toHaveBeenCalledWith();
  });
});
