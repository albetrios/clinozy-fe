import * as Sentry from '@sentry/react';
import type { AnyRouter } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { platformConfig } from '@/core/config/env.ts';
import { scrubRecordingEvent } from '@/lib/telemetry-scrub.ts';
import type { AuthUser } from '@/shared/auth/types.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import {
  ACCEPT_ALL_CONSENT_PREFERENCES,
  REJECT_ALL_CONSENT_PREFERENCES,
} from '@/shared/store/useConsentStore/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import {
  answerConsentForTests,
  resetConsentForTests,
} from '@/tests/utils/consent-cookie.ts';

import {
  initSentry,
  SENTRY_FAILED_REQUEST_STATUS_CODES,
  sentryTracePropagationTargets,
} from './sentry.ts';

vi.mock('@sentry/react', () => ({
  init: vi.fn(),
  setUser: vi.fn(),
  setTag: vi.fn(),
  tanstackRouterBrowserTracingIntegration: vi.fn(() => ({ name: 'router' })),
  httpClientIntegration: vi.fn(() => ({ name: 'http' })),
  captureConsoleIntegration: vi.fn(() => ({ name: 'console' })),
  reportingObserverIntegration: vi.fn(() => ({ name: 'reporting' })),
  extraErrorDataIntegration: vi.fn(() => ({ name: 'extra' })),
  replayIntegration: vi.fn(() => ({ name: 'replay' })),
  browserProfilingIntegration: vi.fn(() => ({ name: 'profiling' })),
  consoleLoggingIntegration: vi.fn(() => ({ name: 'logs' })),
  feedbackIntegration: vi.fn(() => ({ name: 'feedback' })),
  addIntegration: vi.fn(),
  addEventProcessor: vi.fn(),
  captureMessage: vi.fn(),
  getReplay: vi.fn(),
  // A plain function, not vi.fn: resetAllMocks would otherwise drop the callback.
  withStaticSpan: <T>(callback: T) => callback,
}));

type MutableConfig = {
  sentryDsn: string | undefined;
  appVersion: string | undefined;
  appBuildId: string | undefined;
};
const config = platformConfig as unknown as MutableConfig;
const ROUTER = {} as AnyRouter;

function initConfig() {
  return vi.mocked(Sentry.init).mock.calls[0]?.[0] as Parameters<
    typeof Sentry.init
  >[0] & {
    beforeSend: (event: unknown, hint?: unknown) => unknown;
    beforeSendTransaction: (event: unknown) => unknown;
    beforeBreadcrumb: (breadcrumb: unknown) => unknown;
    beforeSendSpan: (span: unknown) => unknown;
  };
}

/**
 * A click on the patient rail as Sentry's `htmlTreeAsString` names it: PatientRail's
 * `aria-label` is the patient's name, and a rail button's `title` names them too.
 */
const PATIENT_RAIL_CLICK =
  'main.flex > aside.bg-card.w-72[aria-label="Priya Sharma"] > div.flex > button.rounded-full[type="button"][title="Call Priya Sharma"]';

describe('initSentry', () => {
  const { sentryDsn, appVersion, appBuildId } = config;

  beforeEach(() => {
    vi.resetAllMocks();
    useAuthStore.setState({ user: null });
    useOrganizationStore.getState().clearOrganization();
    resetConsentForTests();
  });

  afterEach(() => {
    Object.assign(config, { sentryDsn, appVersion, appBuildId });
  });

  it('is a no-op without a DSN', async () => {
    config.sentryDsn = undefined;
    await initSentry(ROUTER);
    expect(Sentry.init).not.toHaveBeenCalled();
  });

  // CLINOZY-FE-A kept arriving from "1.24.0" after it was resolved in "1.24.0+<build>".
  it('initializes with the full integration set when a DSN is configured', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    answerConsentForTests(ACCEPT_ALL_CONSENT_PREFERENCES);
    await initSentry(ROUTER);

    expect(Sentry.init).toHaveBeenCalledTimes(1);
    const cfg = initConfig();
    expect(cfg.dsn).toBe('https://key@sentry.example/1');
    // v11's dataCollection defaults collect everything — every category stays off.
    expect(cfg.dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    });
    // Streamed spans would skip the beforeSendTransaction URL scrubbing.
    expect(cfg.traceLifecycle).toBe('static');
    // Without 'trace', browserProfilingIntegration stays 'manual' and never profiles.
    expect(cfg.profileLifecycle).toBe('trace');
    expect(Sentry.replayIntegration).toHaveBeenCalledWith({
      maskAllText: true,
      blockAllMedia: true,
      // A link's target carries the page's query; the SDK's own three stay masked too.
      maskAttributes: ['title', 'placeholder', 'aria-label', 'href'],
      beforeAddRecordingEvent: scrubRecordingEvent,
    });
    // Signed-out boot: user context cleared, org tags cleared.
    expect(Sentry.setUser).toHaveBeenCalledWith(null);
    expect(Sentry.setTag).toHaveBeenCalledWith('organization_id', undefined);
  });

  it('scrubs the page URLs of every Session Replay segment — replay events skip beforeSend (F-1)', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);

    expect(Sentry.addEventProcessor).toHaveBeenCalledTimes(1);
    const processor = vi.mocked(Sentry.addEventProcessor).mock.calls[0]?.[0];
    const segment = {
      type: 'replay_event' as const,
      urls: ['https://app.x.dev/o/clinic/patients?q=Priya%20Shah'],
      request: { url: 'https://app.x.dev/o/clinic/patients?q=Priya%20Shah' },
    };
    const out = (await processor?.(segment, {})) as typeof segment;
    expect(JSON.stringify(out)).not.toMatch(/Priya/);
    expect(out.urls).toEqual(['https://app.x.dev/o/clinic/patients']);
  });

  it('sends trace headers to clinozy-be alone — its exact origin and same-origin /api (F-6)', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);
    expect(initConfig().tracePropagationTargets).toEqual(
      sentryTracePropagationTargets(platformConfig.apiBaseUrl),
    );

    const matches = (targets: RegExp[], url: string) =>
      targets.some((target) => target.test(url));
    const deployed = sentryTracePropagationTargets('https://api.clinozy.example/');
    expect(matches(deployed, 'https://api.clinozy.example/api/v1/app/contacts')).toBe(
      true,
    );
    expect(matches(deployed, '/api/v1/auth/me/context')).toBe(true);
    // Any other host — another `api.` subdomain, a look-alike, a page naming the origin.
    expect(matches(deployed, 'https://api.stripe.com/v1/tokens')).toBe(false);
    expect(matches(deployed, 'https://api.pwnedpasswords.com/range/ABCDE')).toBe(false);
    expect(matches(deployed, 'https://api.clinozy.example.evil.dev/api/v1')).toBe(false);
    expect(matches(deployed, 'https://evil.dev/?u=https://api.clinozy.example/')).toBe(
      false,
    );
    expect(matches(deployed, 'http://localhost:4000/anything')).toBe(false);

    const sameOrigin = sentryTracePropagationTargets('');
    expect(sameOrigin).toHaveLength(1);
    expect(matches(sameOrigin, '/api/v1/app/patients')).toBe(true);
    expect(matches(sameOrigin, 'https://api.example.com/api/v1')).toBe(false);
  });

  it('keeps session recording and profiling off without the analytics consent', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);

    const names = (initConfig().integrations as { name: string }[]).map((i) => i.name);
    expect(names).not.toContain('replay');
    expect(names).not.toContain('profiling');
    // Error reports and logs still run.
    expect(names).toEqual(expect.arrayContaining(['router', 'logs']));
  });

  it('never injects Sentry\'s own feedback widget — "Report a bug" is ours (feat-bug-report D3)', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);

    const names = (initConfig().integrations as { name: string }[]).map((i) => i.name);
    expect(names).not.toContain('feedback');
    expect(Sentry.feedbackIntegration).not.toHaveBeenCalled();
  });

  it('adds session recording on a later grant and stops it on a withdrawal', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    const stop = vi.fn(() => Promise.resolve());
    vi.mocked(Sentry.getReplay).mockReturnValue({ stop } as unknown as ReturnType<
      typeof Sentry.getReplay
    >);
    await initSentry(ROUTER);

    answerConsentForTests(ACCEPT_ALL_CONSENT_PREFERENCES);
    expect(Sentry.addIntegration).toHaveBeenCalledWith({ name: 'replay' });

    answerConsentForTests(REJECT_ALL_CONSENT_PREFERENCES);
    expect(stop).toHaveBeenCalledTimes(1);
    // Granted again in the same page: not re-added (the SDK allows one replay integration).
    answerConsentForTests(ACCEPT_ALL_CONSENT_PREFERENCES);
    expect(Sentry.addIntegration).toHaveBeenCalledTimes(1);
  });

  it('beforeSend drops expected 4xx outcomes and keeps 5xx + filters input breadcrumbs', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);
    const { beforeSend } = initConfig();

    const fourOhFour = {
      originalException: new HttpError('missing', 404, '/api/v1/x', 'GET'),
    };
    expect(beforeSend({ breadcrumbs: [] }, fourOhFour)).toBeNull();

    const fiveHundred = {
      originalException: new HttpError('boom', 500, '/api/v1/x', 'GET'),
    };
    const sent = beforeSend(
      {
        breadcrumbs: [
          { category: 'ui.input', message: 'secret text' },
          { category: 'navigation', message: '/dashboard' },
        ],
      },
      fiveHundred,
    ) as { breadcrumbs: Array<{ category: string; message: string }> };

    expect(sent).not.toBeNull();
    expect(sent.breadcrumbs[0]?.message).toBe('[Filtered]');
    expect(sent.breadcrumbs[1]?.message).toBe('/dashboard');
  });

  it('reports every 5xx response but 503 — the backend reports its own overload', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);

    expect(Sentry.httpClientIntegration).toHaveBeenCalledWith({
      failedRequestStatusCodes: SENTRY_FAILED_REQUEST_STATUS_CODES,
    });
    const reported = (status: number) =>
      SENTRY_FAILED_REQUEST_STATUS_CODES.some(
        ([low, high]) => status >= low && status <= high,
      );
    expect([500, 502, 504, 599].every(reported)).toBe(true);
    expect(reported(503)).toBe(false);
    expect(reported(429)).toBe(false);

    const { beforeSend } = initConfig();
    const overloaded = {
      originalException: new HttpError('unavailable', 503, '/api/v1/x', 'GET'),
    };
    expect(beforeSend({ breadcrumbs: [] }, overloaded)).toBeNull();
  });

  it('observes crash and intervention reports only — never deprecations', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);
    expect(Sentry.reportingObserverIntegration).toHaveBeenCalledWith({
      types: ['crash', 'intervention'],
    });
  });

  it("ignores Cloudflare Turnstile's own console lines — the widget's error-callback drives the UI", async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);
    const patterns = initConfig().ignoreErrors as RegExp[];
    const ignored = (message: string) =>
      patterns.some((pattern) => pattern.test(message));

    expect(ignored('[Cloudflare Turnstile] Error: 110200.')).toBe(true);
    expect(ignored('[Cloudflare Turnstile] Error: 300030.')).toBe(true);
    expect(
      ignored(
        '[Cloudflare Turnstile] Ignored message from unexpected source for event: food.',
      ),
    ).toBe(true);
    expect(ignored('TypeError: Turnstile is not defined')).toBe(false);
  });

  it('beforeSend strips the query from an httpClient 5xx event and its breadcrumbs (SEC-01)', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);
    const { beforeSend } = initConfig();

    // httpClientIntegration sets request.url itself, so dataCollection.urlQueryParams never sees it.
    const sent = beforeSend({
      message: 'HTTP Client Error with status code: 503',
      request: {
        url: 'https://api.x.dev/api/v1/app/patients?limit=50&q=Priya',
        method: 'GET',
      },
      breadcrumbs: [
        {
          category: 'fetch',
          data: { url: '/api/v1/app/patients?q=Priya', method: 'GET' },
        },
        {
          category: 'navigation',
          data: { from: '/a', to: '/organization/acme/patients?q=Priya' },
        },
      ],
    }) as { request: { url: string } };

    expect(JSON.stringify(sent)).not.toContain('Priya');
    expect(sent.request.url).toBe('https://api.x.dev/api/v1/app/patients');
  });

  it('beforeSend strips the query from a reported 5xx’s extras and its HttpError context (SEC-01)', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);
    const { beforeSend } = initConfig();

    // reportError's extras and extraErrorData's copy of the HttpError's own fields.
    const sent = beforeSend(
      {
        message: 'Internal error',
        extra: {
          url: 'https://api.x.dev/api/v1/app/contacts?q=Priya&limit=8',
          queryKey: 'app,contacts',
          method: 'GET',
          status: 500,
        },
        contexts: {
          HttpError: {
            url: 'https://api.x.dev/api/v1/app/contacts?q=Priya',
            status: 500,
          },
        },
      },
      { originalException: new HttpError('Internal error', 500, '/x', 'GET') },
    ) as { extra: { url: string } };

    expect(JSON.stringify(sent)).not.toContain('Priya');
    expect(sent.extra.url).toBe('https://api.x.dev/api/v1/app/contacts');
  });

  it('beforeSendTransaction strips the query from span data — long-animation-frame spans carry the page URL (SEC-01)', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);
    const { beforeSendTransaction } = initConfig();

    const sent = beforeSendTransaction({
      spans: [
        {
          op: 'ui.long_animation_frame',
          data: {
            'browser.script.invoker':
              'https://app.x.dev/organization/acme/patients?q=Priya',
            'code.file.path': 'https://app.x.dev/organization/acme/patients?q=Priya',
          },
        },
      ],
      contexts: {
        trace: {
          data: { 'url.full': 'https://app.x.dev/organization/acme/patients?q=Priya' },
        },
      },
    });

    expect(JSON.stringify(sent)).not.toContain('Priya');
  });

  it('beforeSendTransaction filters typed input from breadcrumbs too', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);
    const { beforeSendTransaction } = initConfig();

    const sent = beforeSendTransaction({
      breadcrumbs: [{ category: 'ui.input', message: 'typed password' }],
    }) as { breadcrumbs: Array<{ message: string }> };

    expect(sent.breadcrumbs[0]?.message).toBe('[Filtered]');
  });

  // Regression: a click's element path carried the patient's name to Sentry (aria-label, title).
  it('a realistic patient-rail click keeps nothing of the patient’s name, on every path out', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    answerConsentForTests(ACCEPT_ALL_CONSENT_PREFERENCES);
    await initSentry(ROUTER);
    const { beforeBreadcrumb, beforeSend, beforeSendTransaction, beforeSendSpan } =
      initConfig();
    const click = () => ({ category: 'ui.click', message: PATIENT_RAIL_CLICK });

    const recorded = beforeBreadcrumb(click());
    const error = beforeSend(
      { breadcrumbs: [click()] },
      { originalException: new HttpError('boom', 500, '/api/v1/x', 'GET') },
    );
    const transaction = beforeSendTransaction({
      breadcrumbs: [click()],
      spans: [{ op: 'ui.interaction.click', description: PATIENT_RAIL_CLICK, data: {} }],
      contexts: {
        trace: { op: 'pageload', data: { 'lcp.element': PATIENT_RAIL_CLICK } },
      },
    });
    const inpSpan = beforeSendSpan({
      op: 'ui.interaction.click',
      description: PATIENT_RAIL_CLICK,
      data: { 'browser.web_vital.inp.target': PATIENT_RAIL_CLICK },
    });
    const replayOptions = vi.mocked(Sentry.replayIntegration).mock.calls[0]?.[0];
    const replayClick = replayOptions?.beforeAddRecordingEvent?.({
      type: 5,
      timestamp: 1,
      data: {
        tag: 'breadcrumb',
        payload: {
          ...click(),
          data: { node: { id: 1, attributes: { 'aria-label': 'Priya Sharma' } } },
        },
      },
    });

    for (const sent of [recorded, error, transaction, inpSpan, replayClick]) {
      expect(sent).toBeTruthy();
      expect(JSON.stringify(sent)).not.toMatch(/Priya|Sharma/);
    }
    expect((recorded as { message: string }).message).toBe(
      'main.flex > aside.bg-card.w-72[aria-label="[Filtered]"] > div.flex > button.rounded-full[type="button"][title="[Filtered]"]',
    );
  });

  it('keeps user and organization tags in sync with the stores', async () => {
    config.sentryDsn = 'https://key@sentry.example/1';
    await initSentry(ROUTER);
    vi.mocked(Sentry.setUser).mockClear();
    vi.mocked(Sentry.setTag).mockClear();

    useAuthStore.setState({ user: { id: 'usr_9' } as AuthUser });
    expect(Sentry.setUser).toHaveBeenCalledWith({ id: 'usr_9' });

    useOrganizationStore.setState({
      organizationId: 'org_1',
      organizationSlug: 'acme',
    });
    expect(Sentry.setTag).toHaveBeenCalledWith('organization_id', 'org_1');
    expect(Sentry.setTag).toHaveBeenCalledWith('organization_slug', 'acme');
  });
});
