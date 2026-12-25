import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

import { describe, expect, it, vi } from 'vitest';

import { renderServiceWorkerRegistration } from '../../plugins/service-worker-registration.ts';

/**
 * A browser that refuses a service worker (workers off, a private window, a failed `sw.js`
 * fetch) must cost offline support only — never an unhandled rejection. `vite-plugin-pwa`'s
 * own `registerSW.js` called `register()` bare, and Sentry reported every refusal ("Rejected"
 * from `/registerSW.js`); the registration is ours now (`plugins/service-worker-registration.ts`).
 */
describe('the service worker registration catches a refused register()', () => {
  function runRegistration(register: () => Promise<unknown>) {
    let onLoad: (() => void) | undefined;
    const info = vi.fn();
    // eslint-disable-next-line sonarjs/code-eval -- runs the script this repo emits, in a sandbox with fakes
    runInNewContext(renderServiceWorkerRegistration('/'), {
      navigator: { serviceWorker: { register } },
      window: {
        addEventListener: (type: string, listener: () => void) => {
          if (type === 'load') onLoad = listener;
        },
      },
      console: { info },
    });
    return { load: () => onLoad?.(), info };
  }

  it('registers /sw.js for the whole origin once the page has loaded', () => {
    const register = vi.fn(() => Promise.resolve({}));
    const page = runRegistration(register);
    expect(register).not.toHaveBeenCalled();
    page.load();
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
  });

  it('notes a refusal at info (not captured by Sentry) instead of leaving it unhandled', async () => {
    const refusal = new Error('Rejected');
    const page = runRegistration(() => Promise.reject(refusal));
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      page.load();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(page.info).toHaveBeenCalledWith(expect.stringContaining('[PWA]'), refusal);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it("replaces vite-plugin-pwa's own injected registration", () => {
    const config = readFileSync(
      join(import.meta.dirname, '../../vite.config.ts'),
      'utf8',
    );
    expect(config).toMatch(/injectRegister:\s*false/);
    expect(config).toMatch(
      /serviceWorkerRegistration\(\{\s*enabled:\s*mode === 'production'/,
    );
  });
});
