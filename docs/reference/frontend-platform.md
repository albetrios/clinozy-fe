# Frontend platform — cross-cutting runtime

How the SPA bootstraps session context, gates routes, handles errors, and
coordinates optional modules. Complements
[`routing-and-tenancy.md`](./routing-and-tenancy.md) and
[`security-model.md`](./security-model.md).

---

## Boot order

```text
main.tsx
  1. resolveOrganizationFromSubdomain()     — seed org store from hostname (sync)
  2. bootstrapResources()                   — register resource manifests (L7)
  3. React mount (App → RouterProvider)
  4. startAuthBootstrap()                   — silent refresh + hydrateSessionContext
                                              (me/context ∥ organization list)
  5. initObservabilityWhenIdle()            — Sentry + consented analytics
  6. startVersionCheck()                    — new-deployment reload (prod)
  7. subscribeToAuthBroadcast()               — cross-tab logout
```

**Session context** (`shared/tenancy/session-context.ts`):

| API                          | When                                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `hydrateSessionContext()`    | Fetch `me/context`, seed React Query + derived org store; sends the organization list request alongside (cache-first) |
| `invalidateSessionContext()` | Drop cached context and the organization list (logout side-effects, forced refresh)                                   |

Auth bootstrap (`shared/auth/service.ts`) calls `hydrateSessionContext()` after
token refresh. Workspace guards and `/` resolver share the same helper. The
organization guard needs the list as well as me/context; sending both at once
keeps a cold load to one round trip after the refresh instead of two.

Logout and a newer login invalidate the auth generation and session-context
generation before publishing new state. Delayed refresh results must not restore
tokens or users; invalidated context reads reject with `AbortError` before seeding
the query cache, deriving organization state, or returning stale context to a guard.
`hydrateSessionContext(isCurrent?)` also accepts an owner-readiness predicate for
auth hydration. Single-flight cleanup is identity-checked so an older request
cannot clear the promise belonging to a newer session.

These checks protect pending work, not context already delivered to a caller.
Callers doing further asynchronous work must recheck their session before committing
side effects. Keep regression tests for delayed responses, queued refresh locks,
logout, and a newer successful login; do not substitute browser `fixme` or silent
skips for verification.

---

## Configuration

Platform behavior is driven by validated env → `platformConfig` (not runtime config
APIs from clinozy-be).

```text
src/core/config/env-schema.ts     — Zod schema + envSchemaKeys (script-safe)
src/core/config/env.config.ts     — getClientEnv(), window.__CONFIG__ overrides
src/core/config/platform-config.ts — PlatformConfig (auth, modules, deployment)
src/core/config/auth-methods.ts   — AuthMethods + enabledOAuthProviders()
src/lib/i18n/build-env.ts         — allowlisted Vite build injections (buildId, i18n mode)
```

| Concern                 | Env / API                                                                         | Notes                                     |
| ----------------------- | --------------------------------------------------------------------------------- | ----------------------------------------- |
| Auth surface (login UI) | `VITE_AUTH_*`                                                                     | Env-only. No `GET /auth/oauth/providers`. |
| Feature modules (L6b)   | `VITE_DISABLED_MODULES`                                                           | Comma-separated keys on manifest `module` |
| Org deployment mode     | `me/context` + optional `VITE_PERSONAL_ORGANIZATIONS` / `VITE_TEAM_ORGANIZATIONS` | Env override when set                     |
| Session / active org    | `GET /auth/me/context`                                                            | Not env                                   |
| Post-deploy overrides   | `window.__CONFIG__` in `public/config.js`                                         | Keys without `VITE_` prefix               |
| Build metadata          | `VITE_APP_BUILD_ID`, `VITE_APP_VERSION`, `VITE_I18N_BUILD_*` (Vite plugins)       | Read via `build-env.ts` only              |

**Tooling:** `pnpm tool:sync-env-example` keeps `.env.example` in sync with the schema.
**Validators:** `pnpm validate:vite-env` (no env/mode sniffing — `import.meta.env.VITE_*`/`DEV`/`PROD`/`MODE` outside the allowlist, or `.environment`/`.MODE ===` compares),
`pnpm validate:client-env --env <development|production>` (per-environment required + forbidden + strict `allowed` value sets, and no `VITE_` name made with SECRET, PRIVATE or PASSWORD — a `VITE_` value ships to the browser).
**Operators:** [environment-variables runbook](../deployment/runbooks/environment-variables.md).
**Adding keys:** `agent-os/skills/fe-env-schema-add/SKILL.md`.  
**Platform read paths & validators:** `agent-os/skills/fe-platform-hygiene/SKILL.md`.

---

## Security gateway (L1 → L6b)

Composable gates live in `core/security/gateway.ts`:

```ts
gatewayFromManifest(manifest) // manifest.permission + manifest.module + manifest.onDeny
gatewayFromPolicy({ permission, module, onDeny })
gateway(requireSession, requirePermissionGate(...), requireModuleGate(...))
```

Protected routes in `routeTree.tsx` call `gatewayFromManifest` where the island
declares RBAC/module policy (e.g. a clinic room). Org-scoped tenancy gates
(`resolveActiveOrg`, `requireOrgStatus`, …) run **before** or **after** per route
needs — see [`GUARDS.OVERVIEW.md`](../../src/app/guards/GUARDS.OVERVIEW.md).

`requireFeature(moduleKey)` in `core/security/gates/require-module.ts` is a
synchronous helper for ad-hoc loaders. Routes with a manifest should use
`gatewayFromManifest` (L6b via `manifest.module`) instead — disabled modules
resolve to `notFound()` (404).

---

## Module key catalog (L6b)

Deployment env `VITE_DISABLED_MODULES` (comma-separated) disables feature
surfaces. Manifest `module` keys must match this catalog:

| Key            | Surfaces (today / planned)                                  |
| -------------- | ----------------------------------------------------------- |
| `billing`      | Settings billing panel; subscription hooks                  |
| `members`      | Members resource registry reference; settings members panel |
| `integrations` | Settings integrations panel (planned)                       |

The clinic rooms carry one key each (`APP_MODULES`, `src/core/config/app-modules.ts`).
The `app-` prefix is the rooms' code name — the word clinozy-be uses for the same
records (`/api/v1/app/…`, schema `app`); the screens still say "clinic".

| Key                | Room (its routes and nav entry)                            |
| ------------------ | ---------------------------------------------------------- |
| `app-today`        | Today                                                      |
| `app-leads`        | Leads                                                      |
| `app-appointments` | Appointments                                               |
| `app-patients`     | Patients and the patient file                              |
| `app-medical`      | Medical — still on fixtures, so production must disable it |
| `app-stock`        | Clinic stock                                               |
| `app-payments`     | Payments and invoices                                      |
| `app-tasks`        | Tasks                                                      |
| `app-offerings`    | Offerings                                                  |
| `app-users`        | Users (Team, Roles & access)                               |
| `app-branches`     | Branches (its own room since change-branches-in-navbar)    |

UI should hide nav/settings entries via `isModuleEnabled()` when a module is
off — routes still 404 via the gateway if linked directly.

---

## HTTP errors

| Concern             | Location                                                              |
| ------------------- | --------------------------------------------------------------------- |
| User-facing message | `shared/errors/errorHandler.ts` → `mapApiError`                       |
| 422 → form fields   | `lib/forms/map-validation-errors.ts` → RHF `setError`                 |
| 429 rate limit      | `shared/errors/rate-limit.ts` + `RateLimitNotice` component           |
| Global toast        | `notifyError()` / `notify.ts` via query/mutation `meta.notifyOnError` |

**Custom toasts:** application code calls `notify.ts`, which assigns or preserves
a stable ID before publishing immediate feedback and handing it to the deferred
`notify-runtime.tsx` adapter. Keep that ID across replacement, dismissal, and
renderer handoff. Never forward an undefined ID to Sonner's `toast.custom()`;
the bridge, not Sonner, owns ID generation for this path. The renderer adapter
and real-Sonner integration tests protect dismissal and replacement behavior.

**422 mapping:** pass mutation errors through `mapValidationErrors(error, setError)`
before falling back to `notifyError`.

---

## Offline stance

The app is **online-first**. There is no offline mutation queue or service-worker
write path for API calls.

- `OfflineIndicator` (`shared/components/OfflineIndicator/`) shows a dismissible
  banner when `navigator.onLine` is false.
- **Navigations** (`src/sw.ts`) go to the network first; when that fetch fails the
  worker serves the **precached app shell** (`index.html`), never a blanket
  "offline" page. A failed fetch is not proof of being offline — a stale DNS answer
  after a record change, a captive portal or a TLS failure reject it while the
  device is online — and the shell boots without the network, so the app decides:
  the splash's offline hold (`AppSplashSlot`) when `navigator.onLine` is false,
  `OfflineIndicator` after boot, real errors and retries otherwise.
  `public/offline.html` is the last resort, for a worker with no shell cached.
  A network that is only **slow** gets two seconds, then the same shell opens and
  `core/version` moves it to the newest release if it is an older one. Three loads
  wait for the network however long it takes: `/callback/<provider>` and
  `/accept-invite/<id>`, whose one-time code or token an update reload would waste, and a
  reload, which is how a tab reaches the new release.
  Precached files sit under revisioned cache keys (`?__WB_REVISION__=…`): look them
  up with `matchPrecache('<file>')`, never `caches.match('/<file>')`, which misses.
  Pinned by `src/sw.test.ts`.
- **The precache is the app shell**, not the whole app (`plugins/app-shell-precache.ts`,
  `injectManifest.manifestTransforms`): the root files (`index.html`, `offline.html`, the
  init scripts, `config.js`, icons), `index.html`'s first paint (entry, modulepreloads,
  stylesheet), the fonts, and the chunks the root route loads lazily at boot
  (`AppSplashSlot`, `CriticalUpdateNotice`, `ConsentBanner`) with their static imports. Every
  room, form and drawer chunk is fetched when first used and kept by the `app-assets` runtime
  cache. A renamed shell chunk fails the build; `tests/ci/app-shell-precache.policy.test.ts`
  pins the selection.
- One retry budget: the fetch client's. TanStack Query never repeats an error the client
  answered (`HttpError`, any status), so a failed read is on screen after its four tries (~7 s);
  it surfaces via a `LoadFailure` (`useRoomList`, `useListLoadError`, `queryFailure`),
  `QueryBoundary` / `RetryError`.
- Below that, `apiClient` retries idempotent requests (GET, HEAD, OPTIONS, PUT,
  DELETE) after a dropped connection or a 5xx, with exponential backoff (1 s, 2 s,
  4 s) that never undercuts a 5xx `Retry-After`: clinozy-be's 503s send 1 s (overload
  guard) or 5 s (pooled-connection deadline). A `Retry-After` beyond
  `HTTP.MAX_RETRY_AFTER_MS` (5 s) surfaces the error instead, as a 429's does. The error
  keeps the header's seconds on `HttpError.retryAfterSeconds` (clinozy-be sends the wait only
  there); `getRateLimitRetryAfterSeconds` and `RateLimitNotice` count down from it.
- Users should not lose in-progress **local** drafts: onboarding uses
  `useUnsavedChangesGuard` + persisted `useOnboardingStore`; settings panels
  register dirty state via `SettingsDirtyProvider`. The record drawer
  (`shared/components/RecordDrawer/`) routes every exit of a dirty drawer — ×,
  Cancel, backdrop, Esc — through the guard's `confirmDiscard`, and the browser
  Back through its route blocker, so all of them ask "Discard changes?" first;
  while a save runs every exit is held. Every drawer that holds typed work passes `dirty`
  (fix-lane-eight-edge-cases D3): measured against what it opened with, so a prefill is the
  field's own default (`form.resetField(name, { defaultValue })`), not an edit. A drawer that
  moves within its own page (Day close's day) adds `dirtyOffPageOnly`.

Do not silently drop failed writes — show error + retry affordance.

### Service worker registration

`plugins/service-worker-registration.ts` emits `/registerSW.js` and loads it deferred from
`index.html` (production builds only, like the worker itself); `VitePWA` keeps
`injectRegister: false`. The script registers `/sw.js` on `load` and **catches** a refusal
(workers off, a private window, a failed `sw.js` fetch) with an `info` line — the plugin's own
script called `register()` bare, so every refusal was an unhandled rejection in Sentry. Pinned by
`tests/ci/service-worker-registration.policy.test.ts`.

### Service worker emergency reset

Users cannot clear site data, so a misbehaving worker is fixed by a deploy. The
browser checks `/sw.js` for a new version on navigation, bypassing the HTTP cache
for the worker script, so an ordinary fix ships as a normal release and reaches
every open tab through the version-update handshake below. When the worker itself
has to go:

1. Set `selfDestroying: true` in the `VitePWA` options (`vite.config.ts`) and
   release. The emitted `sw.js` skips waiting, unregisters itself, reloads every
   open tab onto the network and deletes every cache — no user action.
2. Keep that release live long enough for returning users to visit (weeks, not
   hours), then drop the flag in a follow-up release to bring the worker back.
3. Never remove the worker by deleting `src/sw.ts` or the `VitePWA` plugin: the
   SPA catch-all in `netlify.toml` would answer `/sw.js` with `index.html` (200,
   `text/html`), the browser's update check fails on the MIME type, and the old
   worker keeps control of every returning user.

---

## New-deployment reload

Production only (`startVersionCheck()` in `main.tsx`):

- Polls `/version.json` every **5 min** while visible + on tab refocus
  (`src/core/version/check.ts`); hidden tabs pause polling.
- First poll ~**2s** after bootstrap (`VERSION_CHECK_INITIAL_DELAY_MS`).
- When `buildId` differs from `VITE_APP_BUILD_ID`, shows a **persistent info toast**
  (“Update available” + **Refresh now**) via `app/version/show-update-available-toast.ts`,
  and **pre-warms** the new build’s service worker (`registration.update()`) so it is
  already `waiting` by reload time.
- **Dismiss (×)** snoozes re-notification for **15 minutes** per buildId
  (`version-update-snooze.ts`); idle / hidden-tab reload still applies as backstop. A lazy chunk
  found missing over unfinished work offers the update again at once.
- Reload is **deferred** until safe: never over **unfinished work**; **immediately when
  the tab is hidden**; otherwise after ~60s idle. Unfinished work
  (`src/lib/unfinished-work.ts`) is a focused field, an open drawer, sheet or confirm with
  a form in it, or a hold a screen registered: a dirty guard, kept text (chat, notes), a
  write on its way, a file not stored yet (a failed one behind its Retry too), a delete in its
  Undo time, the sign-in code step. The command palette and a search box
  nobody is typing in hold nothing.
- A **stale lazy chunk** is the second trigger, and it does not wait for the poll:
  a tab open across a deploy still `import()`s the old content-hashed files, which
  now 404 (`netlify.toml` answers a missing `/assets/*` with a real 404 instead of
  rewriting it to `index.html`). `vite:preloadError` →
  `src/core/version/stale-chunk-recovery.ts`, which confirms a different `buildId`
  via `isNewBuildAdvertised()` before running the same `reloadOntoLatestBuild()` —
  offline, a flaky CDN and the cosmetic icon/route prefetches raise the same event
  and must not trigger a reload. Once per `buildId` under its own marker key, never
  over unfinished work (the version check takes over then, `requestVersionCheck()`), and
  never `preventDefault()`ed (that would make the failed import resolve with `undefined`).
  A drawer whose own chunk is missing shows a placeholder or a failure card; neither holds
  work, so it still recovers by the reload.
- The reload is **handed through the service worker** (`reloadOntoLatestBuild()`:
  `SKIP_WAITING` → `controllerchange` → reload, 10s deadline fallback) so it lands on
  the NEW precached shell — a bare `location.reload()` under the old controlling
  worker would re-serve the old one. `src/sw.ts` activation is message-driven, never
  an unconditional `skipWaiting()`. Both error boundaries reuse the same helper.
- User can tap **Refresh now** anytime — same reload path as the automatic one.
- At most one reload per advertised `buildId` (sessionStorage loop guard).

### Critical updates

Most releases wait for a safe moment (above). A release that open tabs must not keep
running — a security fix, a clinozy-be change an older bundle would break on — is
**critical**, and every older tab is made to take it within a minute.

- **Marking one:** set `MINIMUM_SUPPORTED_VERSION`
  (`src/core/version/minimum-version.constants.ts`) to the patch bump of the current
  release, in the PR that carries the fix —
  [release-versioning.md → Critical releases](../process/release-versioning.md#critical-releases-forced-update).
  Reviewed in code and pinned to the release tag, so a rollback rebuilds the older tag
  with its own floor.
- **The build** (`plugins/version-json.ts`) writes `version` (`VITE_APP_VERSION`) and,
  only when this build meets the floor, `minimumVersion` into `version.json`
  (`advertisedMinimumVersion`, `src/lib/app-version.ts`) — trunk builds still carrying
  the previous release advertise nothing. A floor that is not `major.minor.patch` fails
  the build.
- **The tab** (`src/core/version/check.ts`) treats a deploy as critical only when it
  is sure: its own baked-in version is below `minimumVersion` AND the advertised build
  meets it. Anything unknown — no version (local builds), a missing or malformed field —
  takes the ordinary path, so a guess never forces a reload.
- **What the user sees:** on the boot splash, or in a hidden tab with no unfinished work, an
  immediate reload.
  On screen, the **"Update required"** notice (`app/version/CriticalUpdateNotice.tsx`) —
  the design's notice pill, bottom centre, as `OfflineIndicator`, one layer above the
  cookie card (`z-alert`) — counting down `CRITICAL_UPDATE_GRACE_MS` (60 s) with
  **Update now** (a phone shows the bare time beside the title; the sentence does not
  fit). It cannot be dismissed or snoozed, replaces any "Update available" toast, and
  does not cover the page, so the user can still press Save. The root route mounts
  only its lazy shell (`CriticalUpdateNoticeLazy`) — the pill loads, precached by the
  service worker, when a countdown starts. At the deadline the tab reloads **even over
  unfinished work**; unsaved drawers, Settings and onboarding still get the browser's own leave
  prompt (`useUnsavedChangesGuard`'s `enableBeforeUnload`). A safe moment before the
  deadline (idle, the tab hidden) reloads sooner.
- **Offline at the deadline:** the tab waits for the `online` event — an offline reload
  would only re-serve the cached old shell — and the notice yields its slot to
  `OfflineIndicator` meanwhile.
- **Never a loop:** the deadline is set once (later checks never restart or extend
  it), and the shared reload marker stands down if a reload for that build already
  happened.
- **Analytics:** `deployment_update_required`, `deployment_update_required_reload_clicked`.
- **Pinned by:** `src/core/version/check.test.ts` (critical update),
  `app/version/CriticalUpdateNotice.test.tsx`, `app/version/CriticalUpdateNoticeLazy.test.tsx`
  (off the first paint), `app/version/show-critical-update.test.ts`,
  `src/lib/app-version.test.ts`, `tests/ci/minimum-version.policy.test.ts`.

See **`docs/reference/cross-browser-support.md`** and **`docs/reference/tools-and-usage.md`**.

---

## Observability (Sentry)

Production error monitoring is wired whenever **`VITE_SENTRY_DSN` is set**
(`.env.local` for local QA, Netlify/GitHub for deploys). Error reports are **not**
consent-gated; session replay and profiling are, like PostHog (the cookie card's Analytics category). Sentry env: **`local`** in `pnpm dev`, **`production`** on deploy.

| Layer                      | Location                                       | Sentry product                 |
| -------------------------- | ---------------------------------------------- | ------------------------------ |
| Init (idle, post-splash)   | `app/observability/sentry.ts`                  | SDK bootstrap                  |
| React root boundary        | `App.tsx` → `reportReactError`                 | Issues + component stack       |
| Route boundary             | `app/routes/ErrorBoundary.tsx` → `reportError` | Issues                         |
| Query/mutation failures    | `core/http/queryClient.ts`                     | Issues + query/mutation extras |
| Router + fetch tracing     | TanStack + `httpClientIntegration`             | Performance                    |
| Session replay + profiling | only while Analytics is allowed (cookie card)  | Replays, Profiles              |
| Web Vitals (poor only)     | `app/observability/performance.ts`             | Issues (warning)               |
| Source maps                | `vite.config.ts` + CI secrets                  | Releases                       |

Full data catalog, env vars, local verification, and Sentry project checklist:
**[`docs/integrations/sentry-frontend.md`](../integrations/sentry-frontend.md)**.
PostHog, web-vitals and Sentry's replay and profiling are consent-gated; error reports are not. Full PostHog
event catalog: **[`docs/integrations/posthog-frontend.md`](../integrations/posthog-frontend.md)**.

---

Use `shared/components/QueryBoundary` for **server-state panels** (settings
sections) that depend on TanStack Query:

1. **Wrap the query at the panel boundary** — parent holds `useQuery` / hook;
   child render-prop receives typed `data`.
2. **Do not** duplicate loading/error branches inline (`isLoading` + `<Skeleton>` +
   `isError` + `<p role="alert">`) when `QueryBoundary` covers the same UX.
3. **Mutations** stay outside the boundary — use `notifyError` / form helpers on
   failure.
4. **Custom loading** — pass `loading=` only when the default skeleton is wrong
   for the layout.
5. **Error copy** — pass `errorMessage=` for domain-specific retry text; default
   uses `errors` namespace.

Migrated panels: `OrganizationMembersPanel`, `OrganizationRolesPanel`,
`AccountBillingPanel`, `OrganizationGeneralPanel`.

---

## Loading Contract

Settings, appearance, and search keep their ready shell and static controls
visible (a drawer that loads on demand shows its own frame — title, sub line,
card bars — while its chunk is in flight). Skeletons belong only to unavailable dynamic content and reserve the
space that content will occupy. Existing content stays visible during refetch;
unknown authentication or permission state must not expose actionable controls.

A section must have its translation namespace before its copy renders. Deferred
chunks need contained failure handling without replacing the surrounding app.
Notification loading must preserve message identity, updates, dismissal, Undo,
promise settlement, and visible error feedback.

These are acceptance requirements, not a claim that every surface already meets
them. Validate each changed workflow with delayed and failed requests on desktop
and mobile production builds, and record remaining gaps in the PR. Preserve the
bundle budgets and measure actual startup work, including eager dynamic imports.

For implementation guidance, see the
[fe-resilient-interactions skill](../../agent-os/skills/fe-resilient-interactions/SKILL.md)
and [fe-bundle-performance skill](../../agent-os/skills/fe-bundle-performance/SKILL.md).

## Resource registry (L7)

Reference bootstrap in `core/resources/bootstrap.ts` (called from `main.tsx`):

- `membersResource` — schema + CRUD permissions for future members island
- `listResources()` — nav/dev-tools consumer

Full resource pages register in `<resource>.resource.ts` and call
`registerResource` at bootstrap when the island ships.

---

## Related

- [`pwa-manifest-and-app-icon.md`](./pwa-manifest-and-app-icon.md) — install surface + icon sync
- [`local-production-perf.md`](./local-production-perf.md) — Lighthouse / bundle on production build
- [`route-island-structure.md`](./route-island-structure.md) — manifest `module` field
- [`internationalization.md`](./internationalization.md) — i18n CI (`pnpm validate:i18n`)
- [`../deployment/runbooks/environment-variables.md`](../deployment/runbooks/environment-variables.md) — env schema, auth switches, deploy overrides
- [`../deployment/runbooks/csp-trusted-types-production.md`](../deployment/runbooks/csp-trusted-types-production.md) — CSP / Trusted Types ops
- [`../integrations/credentials-and-env.md`](../integrations/credentials-and-env.md) — where to get credentials
