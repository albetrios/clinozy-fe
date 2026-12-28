# Sentry — React frontend observability

Clinozy-fe ships a **production-only** Sentry integration for errors, performance,
session replay, profiling and logs. PostHog owns product analytics;
Sentry owns reliability observability.

**Related:** [Source map upload](./sentry-sourcemaps.md) · [Credentials](./credentials-and-env.md) · [Security model](../reference/security-model.md)

---

## Is Sentry “added” to the frontend?

**Yes.** The SDK is installed (`@sentry/react`), bootstrapped from `main.tsx`, and
wired through error handlers, TanStack Query, and the router.

**Activation:** whenever **`VITE_SENTRY_DSN`** is set — including **`pnpm dev`**
with `.env.local`. No production build required.

Without a DSN, init is a no-op. Error reports are **not** gated by the consent card
(legitimate-interest error monitoring); session replay and profiling are, like
PostHog (see **Consent** below).

To verify in dev:

```bash
pnpm dev
# after app load, browser console:
throw new Error('Sentry dev test');
```

Events appear under environment **`local`** (from `VITE_APP_ENV`) in Sentry → Issues.

### Keeping local dev out of Sentry

With a DSN in `.env.local`, local dev reports to the **same Sentry project as the deploys**:
its events are tagged `local`, but they still land in the project's issues, alerts and quota.
If you don't want that, leave the DSN blank in `.env.local`:

```bash
# .env.local
VITE_SENTRY_DSN=
```

Restart `pnpm dev` if it is running. An empty DSN is valid ("empty disables Sentry" in
`env-schema.ts`) and makes init a no-op: nothing is sent and nothing else changes. To watch an event
arrive, set it for one session only: `VITE_SENTRY_DSN=<dsn> pnpm dev` (a shell variable beats the
file).

This covers runtime events only. Source-map uploads are a separate switch, and a local build never
makes one unless asked (`pnpm build --sentry` — see [sentry-sourcemaps.md](./sentry-sourcemaps.md)).

---

## Architecture

```mermaid
flowchart TB
  subgraph boot [Boot — main.tsx]
    A[React mount] --> B[Splash dismiss + idle]
    B --> C["initSentry(router)"]
    C --> D{DSN + PROD?}
    D -->|yes| E[Sentry.init + integrations]
    D -->|no| F[no-op]
  end

  subgraph capture [Event capture]
    G[Global ErrorBoundary] --> H[reportReactError]
    I[Route ErrorBoundary] --> J[reportError]
    K[Query/Mutation onError] --> J
    L[Poor Web Vitals] --> M[captureMessage warning]
    N[Console error/warn] --> E
    O[fetch /api] --> E
    P[Router navigations] --> E
  end

  E --> Q[(Sentry cloud)]
  H --> Q
  J --> Q
  M --> Q
```

**Lazy load:** `sentry.ts` (init, integrations, filters) is imported by `main.tsx`
behind an `import()` once the app is idle, and `@sentry/react` is a further dynamic
import inside `initSentry`, so neither lands on the critical preload path. The one
entry-resident piece is `report-react-error.ts`, the root boundary's small reporter;
`reportError` / `reportReactError` lazy-import the SDK the same way.

**Consent:** error reports, logs and feedback run under **legitimate interest** and
are **not** gated by the consent card. **Session replay and profiling are** (the Analytics category of the cookie card):
`buildIntegrations` adds them only while the analytics consent stands; a later grant
adds replay (`Sentry.addIntegration`, sampled as configured), a withdrawal stops it at
once (`Sentry.getReplay()?.stop()`). Profiling is decided at init only — the SDK can
neither add nor stop it mid-session — so a changed answer reaches it at the next load.

---

## Environment variables

| Variable            | Where                             | Purpose                                      |
| ------------------- | --------------------------------- | -------------------------------------------- |
| `VITE_SENTRY_DSN`   | GitHub Environment / `.env.local` | Client DSN — **required for any events**     |
| `SENTRY_AUTH_TOKEN` | CI / local build only             | Upload source maps — only when a build asks¹ |
| `SENTRY_ORG`        | CI / local build only             | Org slug for source map plugin               |
| `SENTRY_PROJECT`    | CI / local build only             | Project slug for source map plugin           |
| `VITE_APP_VERSION`  | Build                             | First part of the Sentry release name        |

¹ The deploy workflow's `SENTRY_UPLOAD_SOURCEMAPS=true`, or `pnpm build --sentry`; a token in an
env file alone uploads nothing ([sentry-sourcemaps.md](./sentry-sourcemaps.md)).

Runtime override: `window.__CONFIG__.SENTRY_DSN` in `public/config.js` (no `VITE_`
prefix) — same resolution order as other platform keys.

---

## What data Sentry receives (full catalog)

Use this table when configuring Sentry dashboards, alerts, and sampling.

### Issues (errors)

| Source                       | Code path                                          | Notes                                                      |
| ---------------------------- | -------------------------------------------------- | ---------------------------------------------------------- |
| Uncaught JS errors           | Default SDK handlers + `globalHandlersIntegration` | Automatic                                                  |
| Unhandled promise rejections | Default SDK                                        | Automatic                                                  |
| React root / boundary        | `App.tsx` → `reportReactError`                     | Component stack linked via `captureReactException`         |
| Route errors                 | `ErrorBoundary.tsx` → `reportError`                | Skips HTTP 404                                             |
| TanStack Query failures      | `queryClient.ts` `QueryCache.onError`              | Includes `queryKey` extra                                  |
| TanStack Mutation failures   | `MutationCache.onError`                            | Includes `mutationKey` extra                               |
| Manual                       | `reportError(err, context?)`                       | HTTP metadata (url, method, status) — **no response body** |
| Poor Core Web Vitals         | `performance.ts`                                   | Warning-level message when rating = `poor`                 |
| HTTP client failures         | `httpClientIntegration`                            | 5xx responses except 503 (backend overload, BE-reported)   |
| Console                      | `captureConsoleIntegration`                        | `error` and `warn` levels; Turnstile's own lines ignored   |
| Reporting API                | `reportingObserverIntegration`                     | Crash / intervention reports (deprecations not observed)   |

**User context:** `user.id` only (no email/name). Set on init + auth store subscribe.

**Organization context:** tags `organization_id`, `organization_slug` from
`useOrganizationStore` (init + subscribe).

**Build context:** tag `app.build_id` from `VITE_APP_BUILD_ID`.

**Release:** `<VITE_APP_VERSION>+<VITE_APP_BUILD_ID>` (`sentryReleaseName`), the same name the
source-map upload uses — ties issues to the deployed build, so one resolved in a release reopens
when a later build reports it.

### Performance (transactions & spans)

| Integration                               | What you see in Sentry                                   |
| ----------------------------------------- | -------------------------------------------------------- |
| `tanstackRouterBrowserTracingIntegration` | Route navigations, pageload, `beforeLoad` timing         |
| `httpClientIntegration`                   | `fetch` / XHR spans to `/api/*` and configured API hosts |
| `browserProfilingIntegration` (prod)      | CPU profiles attached to sampled transactions            |

> **Profiling needs a response header.** `browserProfilingIntegration` drives the
> browser's JS self-profiler, which refuses to start unless the document is served
> with `Document-Policy: js-profiling` — the SDK then logs a document-policy
> violation on every page load and drops every profile. The header ships on `/*`
> from [`public/_headers`](../../public/_headers); Netlify matches header rules
> against the request path, so under the SPA rewrite a narrower `/index.html` rule
> would miss `/dashboard` and friends. Pinned by
> `tests/security/static-security-config.security.test.ts`.

**Sampling (production defaults in `sentry.ts`):**

| Setting                    | Value                                                                                                               | Sentry UI                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `tracesSampleRate`         | `0.1` (10%)                                                                                                         | Performance → Transactions                                |
| `profileSessionSampleRate` | `1.0` of sessions, `profileLifecycle: 'trace'` (profiles while a trace is active)                                   | Performance → Profiles                                    |
| `tracePropagationTargets`  | same-origin `/api/` and the exact `VITE_API_BASE_URL` origin — never another host (`sentryTracePropagationTargets`) | Distributed traces to clinozy-be when BE also uses Sentry |

### Session Replay (production)

| Setting                    | Value                                                                                                                                                                                                                                                                     | Sentry UI                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `replaysSessionSampleRate` | `0.1`                                                                                                                                                                                                                                                                     | Replays → normal sessions                               |
| `replaysOnErrorSampleRate` | `1.0`                                                                                                                                                                                                                                                                     | Replays → 100% when an error occurs                     |
| Privacy                    | `maskAllText: true`, `blockAllMedia: true`, `maskAttributes` adds `href`; `beforeAddRecordingEvent` and an event processor drop the query from every recorded and segment URL, and the element text from a recorded click (`scrubRecordingEvent`, `scrubReplayEventUrls`) | All text masked, media blocked, no search term in a URL |

Use replays to reproduce UI bugs with masked DOM — no readable user input.

One URL the SDK offers no hook for: rrweb's meta event records `location.href` (query
included) at each full snapshot. Keep `VITE_SENTRY_REPLAYS_SESSION_SAMPLE_RATE` and
`VITE_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE` at `0` in an environment whose search terms must
never reach Sentry at all.

### Logs (production)

`consoleLoggingIntegration({ levels: ['warn', 'error'] })` sends structured logs to
**Sentry → Logs**; since SDK v11 the integration alone turns logs on (`enableLogs` is
gone). Useful for correlating warnings with errors in the same trace.

### User feedback — not Sentry's

Sentry's `feedbackIntegration` is **not** used. "Report a bug" is the app's own widget
(`shared/components/BugReport/`, iteration `feat-bug-report-2026-10-13-dgnx`): one textbox with
the browser's native speech-to-text, sent to clinozy-be (`POST /api/v1/users/me/bug-reports`),
which stamps the signed-in person from the session and keeps the report in Postgres. A test in
`app/observability/sentry.test.ts` pins that the SDK's widget is never injected.

### Releases & source maps

Build-time `@sentry/vite-plugin` uploads maps when a build asks for it (deploys, or
`pnpm build --sentry`) and `SENTRY_AUTH_TOKEN` is set.
Issues then show **original TypeScript** stack frames. See
[sentry-sourcemaps.md](./sentry-sourcemaps.md).

---

## Privacy & scrubbing

All outgoing events pass through scrubbers in `lib/telemetry-scrub.ts`:

- **Every query string and fragment** is dropped from `request.url` (the httpClient
  integration sets it past `dataCollection`), breadcrumb data, span data, the extras
  (`reportError`'s `url`) and every context (the trace's, and `HttpError`'s own fields that
  extraErrorData copies) — a room's search (`?q=`) holds a patient's name or mobile, a reset
  link's `?token=` a secret
- **Query and mutation keys** are reported by their leading words only (`app,contacts`): a
  people search's key ends with what was typed
- **UI input breadcrumbs** → message replaced with `[Filtered]`
- **Element text in a clicked element's path** → `[Filtered]`. Sentry names a clicked or
  measured element by a CSS-like path that spells its `aria-label`, `title`, `alt` and `name`
  — the patient rail's `aria-label` is the patient's name. `beforeBreadcrumb` scrubs every
  `ui.*` breadcrumb as it is recorded; `beforeSend` / `beforeSendTransaction` scrub the
  event's breadcrumbs, `ui.*` span descriptions and the selector attributes
  (`lcp.element`, `cls.source.<n>`, `browser.web_vital.inp.target`); a static
  `beforeSendSpan` covers INP's standalone `ui.interaction` span, which skips
  `beforeSendTransaction`; and `beforeAddRecordingEvent` scrubs Replay's recorded clicks and
  the attributes it copies beside them (`scrubUiBreadcrumb`, `scrubEventElementText`,
  `scrubSpanElementText`, `scrubRecordingEvent`)
- **No PII in user object** — id only
- **No API response bodies** in error extras or contexts: `HttpError.data` is not enumerable
- **`dataCollection` — every category off**: no IP inference (`userInfo`), cookies,
  headers, request/response bodies, query params, GraphQL / gen-AI payloads or local
  variables. Sentry v11 replaced `sendDefaultPii` with this option, and its defaults
  collect all of them.
- **`traceLifecycle: 'static'`** — transactions, not streamed spans, so
  `beforeSendTransaction` keeps scrubbing pageload / navigation URLs (v11 streams spans
  by default, and streamed spans skip that hook).

---

## Sentry project setup checklist

When creating or tuning the Sentry project for this app:

1. **Platform:** JavaScript → React
2. **Alerts:** Issue regressions, spike in `poor` web vitals, P95 LCP/INP
3. **Performance:** Enable if not on plan — we already send transactions
4. **Session Replay:** Enable + confirm masking meets your policy
5. **Profiling:** Enable for browser profiling samples
6. **Logs:** Enable Logs product for `consoleLoggingIntegration` output
7. **Releases:** Named `<VITE_APP_VERSION>+<VITE_APP_BUILD_ID>` by the build and the browser alike
8. **Source maps:** Follow [sentry-sourcemaps.md](./sentry-sourcemaps.md)
9. **Inbound filters:** Optional — ignore browser extension noise in Sentry UI
10. **Teams / ownership:** Route `organization_slug` tag filters to on-call

---

## Key source files

| File                                          | Role                                                    |
| --------------------------------------------- | ------------------------------------------------------- |
| `src/app/observability/sentry.ts`             | Init, integrations, filters, context sync (lazy-loaded) |
| `src/app/observability/csp-violations.ts`     | `reportCspViolations`: what the enforced CSP blocked    |
| `src/app/observability/report-react-error.ts` | `reportReactError` (entry-resident, root boundary)      |
| `src/main.tsx`                                | Idle bootstrap after splash                             |
| `src/App.tsx`                                 | Global `react-error-boundary` → `reportReactError`      |
| `src/app/routes/ErrorBoundary.tsx`            | Route errors → `reportError`                            |
| `src/shared/errors/errorHandler.ts`           | `reportError` with user/org/HTTP context                |
| `src/core/http/queryClient.ts`                | Query/mutation error → `reportError`                    |
| `src/app/observability/performance.ts`        | Web Vitals → PostHog + Sentry warnings                  |
| `src/lib/telemetry-scrub.ts`                  | URL, breadcrumb and element-text scrubbing              |
| `vite.config.ts`                              | Source map upload plugin                                |
| `index.html`                                  | DNS prefetch + CSP allowlist for Sentry ingest          |

---

## Troubleshooting

| Symptom            | Likely cause                                                                   |
| ------------------ | ------------------------------------------------------------------------------ |
| No events in dev   | `VITE_SENTRY_DSN` blank in `.env.local` — on purpose, see above                |
| No events in prod  | Missing `VITE_SENTRY_DSN` on Netlify / GitHub env                              |
| Minified stacks    | Maps not uploaded — check the deploy's `SENTRY_*` secrets                      |
| No replays         | Replay not enabled on Sentry plan or sample rate = 0 in non-prod               |
| CSP console errors | Check `connect-src` names the DSN's ingest host (built from `VITE_SENTRY_DSN`) |

---

## References

- [Sentry React SDK](https://docs.sentry.io/platforms/javascript/guides/react/)
- [TanStack Router integration](https://docs.sentry.io/platforms/javascript/guides/react/features/tanstack-router/)
- [Session Replay](https://docs.sentry.io/platforms/javascript/session-replay/)
- [Browser profiling](https://docs.sentry.io/platforms/javascript/profiling/)
