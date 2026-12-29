# `src/shared/auth/`

Auth runtime — token storage, refresh timer, idle timeout, and login/logout service. Used by the HTTP client, error handler, shared components, and pages alike, so it lives here (reachable by every layer) rather than in `core/`.

## The auth domain map (four homes, by design)

| Concern                                                                | Home                                                                    |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Screens (login, register, reset, verify, MFA, callback)                | `src/pages/<page>/` islands, wrapped by the pathless `auth-shell` route |
| Runtime mechanism (token, refresh, idle timeout, login/logout service) | `src/shared/auth/` (this folder)                                        |
| Screen schemas + fetchers (shared by all auth islands)                 | `src/shared/api/auth-api.ts`, `auth-contracts.ts`                       |
| Gating (route guards + permission checks)                              | `core/rbac/guards.ts` + `app/guards/` (see `GUARDS.OVERVIEW.md`)        |

The split is the dependency rule at work: core may import this folder (runtime trio), pages may not import each other, and the fetchers sit in `shared/api` because 7 islands share them.

## Files

| File                                  | What it does                                                                                                      |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `token.ts` (+ .test)                  | In-memory access-token holder (read by every request)                                                             |
| `service.ts` (+ .test)                | `login()`, `logout()`, `silentRefresh()`, `refreshAccessToken()`, `forceLogout()` — API + token + store           |
| `refresh-timer.ts` (+ .test)          | Background timer that calls `silentRefresh()` shortly before token expiry (delay 5 s … setTimeout's 2^31 − 1 ms)  |
| `idle-timeout.ts` (+ .test)           | Idle timer: warn, then sign out. Wall-clock anchored, shared across tabs, and deaf to activity while warning      |
| `session-lifetime.ts` (+ .test)       | Absolute session cap, plus `hasSessionHint()` — a boot-time guess at which chunks to warm, never an authorization |
| `oauth-callback-sign-in.ts` (+ .test) | The OAuth hand-off's code exchange, started at boot by `main.tsx` and taken once by the callback page             |
| `auth-channel.ts` (+ .test)           | Cross-tab logout broadcast (`BroadcastChannel('clinozy-auth')`) — only logout, never the token                    |
| `types.ts`                            | `AuthUser`, `AuthTokenResponse`, schemas — single source of truth for auth shapes                                 |

The current-session state itself (the `user` + `isAuthenticated`) lives in `src/shared/store/useAuthStore/`.

## The ONE refresh path

`refreshAccessToken()` (service.ts) is the **only** code allowed to call `/auth/refresh`:

- A module-level single-flight promise dedupes concurrent callers — the proactive
  `refresh-timer`, any number of simultaneous 401s in `core/http/fetch-client.ts`, and the
  boot `silentRefresh()` all await the **same** in-flight request.
- A `navigator.locks` Web Lock (`clinozy-auth:refresh`) serializes refreshes **across tabs**
  (falls back to in-tab dedupe where Web Locks is unavailable).
- Why it matters: the backend rotates refresh sessions with reuse-detection — two parallel
  refreshes look like token theft and kill the whole session. Never add a second caller.
- clinozy-be keeps **one live access token per session**: a refresh, a workspace switch
  (`shared/tenancy/switch.ts`) or another tab's refresh retires the token before it. So a
  refresh that waited for the lock while a newer token arrived **does not rotate again** (it
  would retire the token the app now carries), and the 401 handler replays a request whose
  token was replaced while it was in flight with the current token instead of refreshing.
  Only a refused refresh, or a token still rejected after two refreshes, ends the session.
- That one token also names **one organization** — the one the session was last switched to.
  Another tab's switch (or a switch of this tab whose answer was lost) makes the refresh answer
  with a token for that other organization. Inside the refresh lock, a tab whose `me/context`
  names a different organization switches back before the token is set
  (`onThisTabsOrganization`): carried, it would read and write the other clinic's records under
  this tab's screen. A refused switch-back hands the tab to the `/` resolver; one with no answer
  fails the request as unreachable. The org store is not the source — before `me/context` it
  holds the URL's placeholder. And a workspace switch waits for a refresh already in flight
  (`settleInFlightRefresh`), so the refresh's later answer cannot put the left workspace back.
- A refresh the server **refused** (401/403) means the session is gone: the fetch client hands
  the refusal to `endRefusedSession()`. A refusal whose `error.reason` is clinozy-be's own clock —
  `idle_timeout` (30 minutes idle) or `session_expired` (the 12-hour cap) — is a deliberate end:
  `logout({ reason })`, so auto-Google sign-in does not sign the user straight back in (a boot
  refused that way suppresses it too). Any other refusal is a dead session: `forceLogout()`,
  which clears local auth state, broadcasts logout to every tab via `auth-channel.ts`, and
  hard-redirects to `/login` (E-2).
- A refresh that got **no usable answer** — offline, timed out (`HTTP.REFRESH_TIMEOUT`, 5 s),
  throttled (429) or a server fault (5xx) — says nothing about the session. It is retried
  **once** after 600 ms, inside clinozy-be's 10-second grace for the just-superseded refresh
  secret (a lost answer may already have rotated the cookie); a second retry could land outside
  that grace and read as a replay, which revokes every session of the user. If the retry is
  unanswered too, `isRefreshUnanswered()` is true and the 401 handler fails the request as
  unreachable (status 0) **without** signing anyone out. At boot the same goes for `me/context`
  unreachable, throttled or failing: the bootstrap is not settled as signed out — the next guard
  to wait on it (the `/login` page's) asks again, and lands the visitor back in the app once the
  server answers.

## Ending a session: `logout()` vs `forceLogout()`

Two functions, and picking the wrong one produces a sign-out that does not sign
anybody out.

- **`forceLogout()` is LOCAL ONLY.** It clears this tab's token and stores,
  broadcasts to sibling tabs and redirects to `/login` — and leaves the HttpOnly
  refresh cookie valid. Called for a session that is still alive, `/login` boots,
  the silent refresh succeeds, and the guest-only guard sends the user straight
  back into the app. It is right only when the server session is **already
  gone**: a dead session in the fetch client, a deleted account, or the tail of
  `logout()` itself.
- **Nobody can read the page once the session has ended.** An end nobody clicked in this
  tab (`idle_timeout`, `session_expired`, `cross_tab`, `force_logout`) hides `<body>` at
  once, so a slow `/login` leaves no patient on an unattended screen; a clicked sign-out
  (`logout`) keeps the screen for one second at the longest, so the login screen normally
  replaces it directly. The browser's own "Leave site?" cannot hold the page either:
  `useUnsavedChangesGuard` and `guardUnsentWork` ask only while this tab holds a token.
- **The screen is hidden, never cleared, until the page goes.** `forceLogout()`
  ends at once only what the screen does not show (`endSessionOffScreen()`: the
  work in flight, the token and its refresh timer, the session hint, the
  stashed OAuth return-to path and invitation token (`invite-token-stash.ts`:
  the next person to sign in on this tab must not accept with it), the
  onboarding progress saved on this device); what it shows — the user, the
  organization and its permissions, the query cache — is cleared on `pagehide`,
  as the page goes (`leaveForLogin()`). Clearing it before the browser left
  repainted the app being left: the account menu emptied, rooms behind a
  permission vanished and every list refetched without a token. `pagehide` also
  fires for a page the back/forward cache keeps, and one restored from there
  loads again (`pageshow` → `reload()`). The `/login` load that follows skips the
  boot splash (`skipSplashOnNextLoad()` → `public/splash-init.js`), so the
  login screen replaces the app directly. It stays a **full page load** on
  purpose: that is what guarantees nothing of the session — the drafts,
  outboxes and file links modules keep in memory included — reaches the next
  person to sign in. A sibling tab hearing the broadcast leaves the same way;
  one already on `/login` clears at once (`clearLocalAuthState()`).
- **`logout({ reason })` is the ONE way to end a live session.** It dispatches
  the revoke (`POST /auth/logout` with the bearer) and calls `forceLogout()`
  **without waiting for it**. The Account menu, the command palette, **the
  idle-timeout dialog (its button AND its deadline) and the absolute session
  cap** all go through it. `reason` (`logout` · `idle_timeout` ·
  `session_expired`) only labels the `session_ended` analytics event. It is
  single-flight: one gesture, one revoke.

**Signing out does not wait for the network, and the marker is why that is
safe.** Awaiting the revoke first left the user on the app they had just asked
to leave whenever `/auth/logout` was slow. Three things make the instant
redirect correct rather than merely faster: the bearer is read **before**
`forceLogout()` clears it; `clinozy:logout-pending` is written **before**
the redirect, so the `/login` bootstrap refuses to restore the session it would
otherwise silently refresh back into; and the request goes out with
`keepalive`, the one kind a browser finishes across the document unload that
`forceLogout()`'s `window.location.href` causes. The marker is cleared only by
a revoke actually observed to succeed — usually the next boot's, since the
response rarely arrives before the page is gone.

The one thing it does wait for, three seconds at most, is what the person already did: a confirmed
removal still behind its Undo (`unsentWork.sendHeld`), and queued writes such as a role's ticks or a
message on its way (`unsentWork.settle`). They go out while the session can still carry them. With
none, nothing waits.

**A revoke that cannot reach the server is finished at the next boot.** The
commonest moment for an idle sign-out is a laptop waking past its deadline with
Wi-Fi not back yet. `logout()` then records a `clinozy:logout-pending` flag (a
boolean, never a token), and `startAuthBootstrap()` checks it before anything
else: it settles the boot as a guest **at once** — the login screen never waits
for the server — and finishes the revoke behind it: it mints a token from the
refresh cookie, spends it on `/auth/logout`, and drops it; the session is never
hydrated. A sign-in request waits for that revoke first (`settlePendingRevoke()`,
awaited by `authFetch` in `shared/api/auth-api.ts`): its refresh answer sets the
refresh cookie, and one landing after a sign-in's would put the signed-out
session's cookie back over the new one. The flag survives only while the outcome
is unknown (still offline); a refresh the server _rejects_ means there is nothing
left to revoke, and an interactive sign-in clears it so it can never revoke the
new session.

**The OAuth hand-off signs in from boot, and the bootstrap waits for it.** On
`/callback/<provider>`, `main.tsx` starts the code exchange before the router or
React exist (`startOAuthCallbackSignIn()`), beside the app's own download instead of
after the callback page's chunk; the page takes that promise
(`takeOAuthCallbackSignIn()`) — the code is single-use, so it is never sent twice.
The exchange is handed to the bootstrap first (`bootstrapWithSignIn()`), which then
waits for it instead of asking `/auth/refresh`: a refresh beside it would carry the
previous session's cookie while the exchange sets the new one, and whichever answer
landed last would own the cookie jar. With a revoke still pending the boot keeps its
old order — the revoke first, then the page's own exchange — so the hand-off does not
start early.

**A deliberate end also suppresses auto-Google sign-in** for the tab
(`skipAutoGoogleSignIn()`), including in sibling tabs that hear the logout
broadcast. With auto-Google on, `/login` starts OAuth by itself and a live Google
session would sign the user back in without a click. A dead session
(`force_logout`) keeps the convenience — nobody asked to leave.

## The idle timer

`startIdleTimeout()` returns a handle — `extend()` ("Stay signed in") and
`stop()` — and guarantees four things, each of which was once a bug:

1. **The warning is not dismissed by activity in this tab.** The activity
   listeners sit on `document`, so a press on the dialog's own "Sign out" button
   _is_ activity: it used to end the warning on `mousedown`, the dialog closed
   under the pointer and the `click` never landed (Tab + Enter died the same
   way). Once warned, only an explicit choice continues the session.
2. **Idle time is wall-clock time.** Timers do not run while a laptop sleeps and
   are throttled in background tabs, so every checkpoint (a timer, the tab
   becoming visible, window focus) re-reads the clock. A machine that wakes past
   the deadline is signed out at once; one that wakes inside the warning window
   is warned with the **remaining** grace. `onWarn` receives `logoutAt`, the one
   source of truth the dialog's countdown reads.
3. **Activity is shared across tabs** (`storageKey`, `clinozy:last-activity` — a
   timestamp). The session is one per browser but the timer is one per tab:
   unshared, a background tab counts itself idle and signs the user out of the
   tab they are working in. `onActive` now fires **only** for activity in another
   tab.
4. **A page load is not activity.** The timer starts from the stored stamp (from
   now only when there is none), and `startAuthBootstrap` reads that stamp and the
   12 h session start **before** it refreshes. Recording "now" first handed a
   browser left alone for hours its session back on every load. A lapsed session
   is ended as `idle_timeout` / `session_expired` through the pending-revoke path
   (a refresh only to mint the revoke's token, never hydrated); a sign-in
   (`establishSession`) stamps activity, a sign-out clears it.

Browser proof: `tests/e2e/session-timeout.e2e.test.ts` (virtual clock). The unit
suite that mocks the timer cannot see bug 1 — it lived _between_ the two modules;
`SessionTimeoutDialog.sign-out.test.tsx` wires them together and commits between
`mousedown` and `click` the way a browser does.

## Why not `core/`

`core/` is reserved for framework-agnostic _platform_ services that don't know about React or any specific app concern. Auth has app-specific knowledge (the API shape, the user shape) and needs to be reachable by every layer:

- `core/http/fetch-client` — reads the token on every request; on 401 it replays with the
  current token when it was replaced in flight, else awaits the shared `refreshAccessToken()`,
  and calls `forceLogout()` for dead sessions. A call whose 401 is a verdict on a credential,
  not on the token (the step-up password/email-code/TOTP checks in `shared/api/step-up-api.ts`,
  an invitation's accept), passes `skip401` — otherwise a wrong code is refreshed, replayed and
  ends a live session
- `shared/components/SessionTimeoutDialog` — reads auth state, runs the idle timer + the
  absolute cap, and ends the session through `logout()` (never `forceLogout()` alone);
  the warning sits in the confirm frame every confirm shares (`ConfirmPanel`: the end
  panel from `md`, the bottom sheet below) with no × — nothing but its two buttons answers it
- `shared/components/PermissionGuard` — reads `isAuthenticated`
- Most pages — call `login()`, `logout()`, read user

If it lived in `pages/`, the HTTP client (which is in core) couldn't reach it. If it lived in `core/`, app-specific types would pollute the platform layer. `shared/auth/` is the right home.

## Why not in the auth pages

The auth pages (`pages/login/`, `pages/mfa/`, …) hold the _screens_ where users authenticate; their fetchers live in `shared/api/auth-api.ts` (cross-island, so promoted to shared). `shared/auth/` holds the _mechanism_ they all call. Same distinction as page fetchers vs `core/http/fetch-client.ts` (the HTTP client itself).
