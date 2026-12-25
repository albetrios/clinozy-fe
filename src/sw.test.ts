import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { matchPrecache } = vi.hoisted(() => ({
  matchPrecache: vi.fn(async (_url: string): Promise<Response | undefined> => undefined),
}));

vi.mock('workbox-precaching', () => ({
  cleanupOutdatedCaches: vi.fn(),
  precacheAndRoute: vi.fn(),
  matchPrecache,
}));
vi.mock('workbox-routing', () => ({ registerRoute: vi.fn() }));
vi.mock('workbox-strategies', () => ({
  CacheFirst: class {},
  StaleWhileRevalidate: class {},
}));
vi.mock('workbox-expiration', () => ({ ExpirationPlugin: class {} }));

const ORIGIN = 'https://app.example.test';

type Listener = (event: unknown) => void;

/** Stubs the worker global the module registers on, and loads it fresh. */
async function loadWorker() {
  const listeners = new Map<string, Listener>();
  const scope = {
    __WB_MANIFEST: [],
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined) },
  };
  vi.stubGlobal('self', scope);
  await import('./sw.ts');
  return { listeners, scope };
}

/** Dispatches a fetch event; resolves with what the worker answered, or undefined if it passed. */
function dispatchFetch(
  listeners: Map<string, Listener>,
  mode: RequestMode,
  { path = '/login?redirect=%2F', cache = 'default' as RequestCache } = {},
) {
  const request = { mode, cache, url: `${ORIGIN}${path}` };
  const respondWith = vi.fn();
  listeners.get('fetch')?.({ request, respondWith });
  const answer = respondWith.mock.calls[0]?.[0] as Promise<Response> | undefined;
  return { request, answer };
}

function precached(entries: Record<string, string>) {
  matchPrecache.mockImplementation(async (url: string) =>
    url in entries ? new Response(entries[url]) : undefined,
  );
}

describe('service worker', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  describe('navigations', () => {
    it('answers from the network when it can', async () => {
      const { listeners } = await loadWorker();
      vi.mocked(globalThis.fetch).mockResolvedValue(new Response('deployed shell'));

      const { request, answer } = dispatchFetch(listeners, 'navigate');

      expect(globalThis.fetch).toHaveBeenCalledWith(request);
      await expect(answer?.then((response) => response.text())).resolves.toBe(
        'deployed shell',
      );
      expect(matchPrecache).not.toHaveBeenCalled();
    });

    it('serves the precached app shell when the network fetch fails, not the offline page', async () => {
      const { listeners } = await loadWorker();
      vi.mocked(globalThis.fetch).mockRejectedValue(new TypeError('Failed to fetch'));
      precached({ 'index.html': 'precached shell', 'offline.html': 'offline page' });

      const { answer } = dispatchFetch(listeners, 'navigate');

      await expect(answer?.then((response) => response.text())).resolves.toBe(
        'precached shell',
      );
      expect(matchPrecache).toHaveBeenCalledTimes(1);
    });

    it('falls back to the offline page when no shell is cached', async () => {
      const { listeners } = await loadWorker();
      vi.mocked(globalThis.fetch).mockRejectedValue(new TypeError('Failed to fetch'));
      precached({ 'offline.html': 'offline page' });

      const { answer } = dispatchFetch(listeners, 'navigate');

      await expect(answer?.then((response) => response.text())).resolves.toBe(
        'offline page',
      );
      expect(matchPrecache.mock.calls.map(([url]) => url)).toEqual([
        'index.html',
        'offline.html',
      ]);
    });

    it('answers 503 when nothing is cached at all', async () => {
      const { listeners } = await loadWorker();
      vi.mocked(globalThis.fetch).mockRejectedValue(new TypeError('Failed to fetch'));

      const { answer } = dispatchFetch(listeners, 'navigate');

      await expect(answer?.then((response) => response.status)).resolves.toBe(503);
    });

    describe('on a network that does not answer', () => {
      beforeEach(() => {
        vi.useFakeTimers();
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      /** Opens a page whose network answer comes only when `deliver` is called. */
      async function openPage(options?: { path?: string; cache?: RequestCache }) {
        const { listeners } = await loadWorker();
        let deliver!: (response: Response) => void;
        vi.mocked(globalThis.fetch).mockReturnValue(
          new Promise((resolve) => {
            deliver = resolve;
          }),
        );
        const shown = vi.fn<(body: string) => void>();
        const { answer } = dispatchFetch(listeners, 'navigate', options);
        void answer?.then((response) => response.text()).then(shown);
        return { deliver, shown };
      }

      it('opens the precached app shell after two seconds', async () => {
        precached({ 'index.html': 'precached shell' });
        const { shown } = await openPage();

        await vi.advanceTimersByTimeAsync(1_999);
        expect(shown).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);

        expect(shown).toHaveBeenCalledExactlyOnceWith('precached shell');
      });

      it.each([
        ['with no shell cached', {}, undefined],
        [
          'on a sign-in callback, whose code works once',
          { 'index.html': 'precached shell' },
          { path: '/callback/google?code=abc' },
        ],
        [
          'on an invitation link, whose token works once',
          { 'index.html': 'precached shell' },
          { path: '/accept-invite/inv_1?token=abc' },
        ],
        [
          'on a reload, which is after the newest release',
          { 'index.html': 'precached shell' },
          { cache: 'no-cache' as RequestCache },
        ],
      ])('keeps waiting %s', async (_case, entries, options) => {
        precached(entries);
        const { deliver, shown } = await openPage(options);

        await vi.advanceTimersByTimeAsync(10_000);
        expect(shown).not.toHaveBeenCalled();
        deliver(new Response('deployed shell'));
        await vi.advanceTimersByTimeAsync(0);

        expect(shown).toHaveBeenCalledExactlyOnceWith('deployed shell');
      });
    });

    it('leaves every other request to the registered routes', async () => {
      const { listeners } = await loadWorker();

      const { answer } = dispatchFetch(listeners, 'cors');

      expect(answer).toBeUndefined();
      expect(globalThis.fetch).not.toHaveBeenCalled();
    });
  });

  describe('version-update handshake', () => {
    it('activates on a same-origin SKIP_WAITING message', async () => {
      const { listeners, scope } = await loadWorker();
      const waitUntil = vi.fn();

      listeners.get('message')?.({
        origin: ORIGIN,
        data: { type: 'SKIP_WAITING' },
        waitUntil,
      });

      expect(scope.skipWaiting).toHaveBeenCalledTimes(1);
      expect(waitUntil).toHaveBeenCalledTimes(1);
    });

    it('ignores SKIP_WAITING from another origin', async () => {
      const { listeners, scope } = await loadWorker();

      listeners.get('message')?.({
        origin: 'https://elsewhere.example.test',
        data: { type: 'SKIP_WAITING' },
        waitUntil: vi.fn(),
      });

      expect(scope.skipWaiting).not.toHaveBeenCalled();
    });

    it('claims open pages on activate', async () => {
      const { listeners, scope } = await loadWorker();
      const waitUntil = vi.fn();

      listeners.get('activate')?.({ waitUntil });

      expect(scope.clients.claim).toHaveBeenCalledTimes(1);
      expect(waitUntil).toHaveBeenCalledTimes(1);
    });
  });
});
