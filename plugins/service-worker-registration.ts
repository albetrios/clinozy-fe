import type { Plugin } from 'vite';

/** The emitted registration script — the name `vite-plugin-pwa` used, so the precache keeps it. */
export const SERVICE_WORKER_REGISTRATION_FILE = 'registerSW.js';

/**
 * The service worker registration script: register `sw.js` once the page has loaded, and CATCH a
 * refusal. `vite-plugin-pwa`'s own `registerSW.js` calls `register()` bare, so every browser that
 * refuses a worker — Firefox with workers off, a private window, a storage-blocked profile, a
 * failed `sw.js` fetch — raised an unhandled rejection ("Rejected") that Sentry reported as an
 * issue. A refusal only costs offline support; the app runs on, so it is noted at `info`, the one
 * console level Sentry's console integrations do not capture.
 *
 * @param base - Vite's resolved `base` (`/` here): where `sw.js` is served and what it controls.
 */
export function renderServiceWorkerRegistration(base: string): string {
  const workerUrl = JSON.stringify(`${base}sw.js`);
  const scope = JSON.stringify(base);
  return [
    "if ('serviceWorker' in navigator) {",
    "  window.addEventListener('load', function () {",
    `    navigator.serviceWorker.register(${workerUrl}, { scope: ${scope} }).catch(function (error) {`,
    "      console.info('[PWA] Service worker not registered; offline support is off.', error);",
    '    });',
    '  });',
    '}',
    '',
  ].join('\n');
}

/**
 * Emits `registerSW.js` ({@link renderServiceWorkerRegistration}) and loads it from `index.html`
 * as a deferred script — in place of `vite-plugin-pwa`'s `injectRegister`, whose script cannot
 * catch a refused registration. Build only, and only where the worker is built (`enabled`, the
 * same condition as `VitePWA`'s `disable`).
 */
export function serviceWorkerRegistration(options: { enabled: boolean }): Plugin {
  let base = '/';
  return {
    name: 'service-worker-registration',
    apply: () => options.enabled,
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml() {
      return [
        {
          tag: 'script',
          // Deferred: as a plain <script> it is render-blocking on the critical path (~183 ms
          // LCP on Slow 4G); registration has no need to block first paint.
          attrs: { src: `${base}${SERVICE_WORKER_REGISTRATION_FILE}`, defer: true },
          injectTo: 'head',
        },
      ];
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: SERVICE_WORKER_REGISTRATION_FILE,
        source: renderServiceWorkerRegistration(base),
      });
    },
  };
}
