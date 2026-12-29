/**
 * Version check service — detects new deployments and auto-reloads the browser
 * to the latest CDN build, but only at a moment that won't destroy in-flight work.
 *
 * In production only:
 * - Polls /version.json periodically (cache-busting query param) + on tab refocus.
 * - When the advertised buildId differs from the one the app was built with, it
 *   marks a reload **pending** instead of reloading immediately, then applies it
 *   the moment it's *safe*:
 *     • immediately while the app is still on its boot splash (nothing to lose),
 *     • never while work is unfinished (`lib/unfinished-work.ts`): a focused field,
 *       an open form, kept text, a write on its way,
 *     • immediately when the tab is hidden (the reload is invisible),
 *     • otherwise once the user has gone idle (no input for IDLE_AFTER_MS) or
 *       returns to the tab.
 * - A **critical** update — version.json names a `minimumVersion` this bundle's
 *   release is below (`minimum-version.constants.ts`) — does not wait for a safe
 *   moment: on screen it counts down CRITICAL_UPDATE_GRACE_MS from a notice that
 *   cannot be snoozed, then reloads even over unfinished work (unsaved drawers,
 *   Settings and onboarding still get the browser's own leave prompt); on the
 *   boot splash, or in a hidden tab with nothing unfinished, it reloads at once.
 *
 * Users get fresh code after a release without a jarring mid-task reload.
 */

import { platformConfig } from '@/core/config/env.ts';
import { isAppSplashActive } from '@/lib/app-splash.ts';
import { compareReleaseVersions } from '@/lib/app-version.ts';
import { readInjectedAppBuildId, readInjectedAppVersion } from '@/lib/i18n/build-env.ts';
import { hasUnfinishedWork } from '@/lib/unfinished-work.ts';

import {
  alreadyReloadedFor as hasReloadedFor,
  markReloadedFor as recordReloadFor,
} from './reload-marker.ts';
import {
  CRITICAL_UPDATE_GRACE_MS,
  VERSION_CHECK_INITIAL_DELAY_MS,
  VERSION_CHECK_RELOADED_FOR_KEY,
} from './version-check.constants.ts';
import { isVersionUpdateSnoozed, snoozeVersionUpdate } from './version-update-snooze.ts';

// 5 minutes: the visibilitychange re-check catches returning users instantly,
// hidden tabs pause polling entirely, and the browser's own sw.js update check
// on navigations is a third detection path — a faster poll adds requests, not
// meaningful freshness.
const POLL_INTERVAL_MS = 5 * 60_000;
const IDLE_AFTER_MS = 60_000; // consider the user idle after 60s with no input
const SAFE_RECHECK_MS = 10_000; // while a reload is pending, re-test safety this often
// Deadline for the service-worker reload handoff: if the new worker hasn't
// reached `waiting` by then (slow connection mid-install, SW error), fall back
// to a plain reload — the reload-loop guard below keeps a stale-served shell
// from looping.
const SW_ACTIVATE_DEADLINE_MS = 10_000;

/** Input gestures that count as "the user is active" (reset the idle clock). */
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

let initialized = false;

/** The running checker's own check; null while none runs. */
let checkNow: ((asked: boolean) => Promise<void>) | null = null;

function getVersionUrl(): string {
  const base = (import.meta.env.BASE_URL ?? '/').replace(/\/$/, '') || '';
  return `${base}/version.json`;
}

/**
 * The deployed version.json. `version` and `minimumVersion` come from the
 * version-json build plugin and are read as untrusted: either may be absent
 * (a local build, no critical release) or malformed.
 */
type VersionPayload = {
  buildId: string;
  builtAt: string;
  version?: unknown;
  minimumVersion?: unknown;
};

interface VersionCheckUpdateContext {
  buildId: string;
  /** Reload now (marks loop guard + clears pending state). */
  reloadNow: () => void;
  /** Snooze the update toast for this buildId (dismiss / Later). */
  snooze: () => void;
}

/** What {@link VersionCheckOptions.onCriticalUpdate} gets: the deadline and the way out. */
export interface CriticalUpdateContext {
  buildId: string;
  /** When the tab reloads on its own (epoch ms) — the notice counts down to it. */
  reloadAt: number;
  /** Reload now (marks the loop guard and stops the countdown). */
  reloadNow: () => void;
}

export interface VersionCheckOptions {
  /**
   * Called once per newly detected buildId while the tab is visible enough to
   * notify. Use for a "Refresh now" toast; silent reload on hidden tab / idle
   * still runs when a reload is pending.
   */
  onUpdateAvailable?: (ctx: VersionCheckUpdateContext) => void;
  /**
   * Called once when a critical update starts counting down on screen — instead
   * of `onUpdateAvailable`. Render a notice that cannot be dismissed; the reload
   * at `reloadAt` is the checker's own and happens whatever the notice does.
   */
  onCriticalUpdate?: (ctx: CriticalUpdateContext) => void;
}

function getCurrentBuildId(): string | undefined {
  return readInjectedAppBuildId();
}

async function fetchVersion(): Promise<VersionPayload | null> {
  try {
    // `cache: 'no-store'` already bypasses every HTTP cache end-to-end (and the
    // server pins Cache-Control: no-store) — a ?t= query buster would only
    // fragment logs and defeat validators for no extra freshness.
    const res = await fetch(getVersionUrl(), { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as VersionPayload;
    return typeof data?.buildId === 'string' ? data : null;
  } catch {
    return null;
  }
}

function shouldReload(
  latest: VersionPayload | null,
  current: string | undefined,
): boolean {
  if (!(latest && current)) return false;
  return latest.buildId !== current;
}

/**
 * Whether the advertised deploy is critical FOR THIS TAB: version.json names a
 * `minimumVersion`, this bundle's release version is below it, and the advertised
 * build itself meets it. Anything unknown — no version baked into this bundle (a
 * local build), a missing or malformed field, a floor the new build does not
 * meet — is not critical: the ordinary update path still applies, and a guess
 * never forces a reload.
 */
function isCriticalUpdate(latest: VersionPayload): boolean {
  const own = readInjectedAppVersion();
  const { version, minimumVersion } = latest;
  if (!own || typeof version !== 'string' || typeof minimumVersion !== 'string') {
    return false;
  }
  const ownOrder = compareReleaseVersions(own, minimumVersion);
  const latestOrder = compareReleaseVersions(version, minimumVersion);
  return ownOrder !== null && ownOrder < 0 && latestOrder !== null && latestOrder >= 0;
}

/**
 * Reload-loop guard: remember (per tab) which buildId we already reloaded
 * for. If the mismatch survives a reload — the SW handoff hit its deadline
 * and the plain-reload fallback was served by a still-old worker, a CDN edge
 * serving index.html stale, or a half-propagated deploy — reloading again
 * would loop forever, so we stand down until version.json advertises a NEWER
 * buildId. The marker itself lives in `reload-marker.ts`, shared with
 * stale-chunk recovery (each path owns its own key).
 */
const alreadyReloadedFor = (buildId: string) =>
  hasReloadedFor(VERSION_CHECK_RELOADED_FOR_KEY, buildId);

const markReloadedFor = (buildId: string) =>
  recordReloadFor(VERSION_CHECK_RELOADED_FOR_KEY, buildId);

/**
 * Whether the server is advertising a build DIFFERENT from the one this bundle
 * was built as. Resolves `false` when the answer is unknown.
 *
 * @remarks
 * The same comparison the poller makes, exposed for stale-chunk recovery: a
 * failed lazy chunk only warrants a reload if a newer deploy actually replaced
 * it. Offline, a flaky CDN and a genuinely missing chunk all surface as the same
 * `vite:preloadError`, and only this call separates them. Every failure mode —
 * no injected build id, an unreachable or malformed `version.json` — resolves
 * `false`, so an unanswerable question never triggers a reload.
 */
export async function isNewBuildAdvertised(): Promise<boolean> {
  const current = getCurrentBuildId();
  if (!current) return false;
  return shouldReload(await fetchVersion(), current);
}

/**
 * Fire-and-forget: ask the browser to fetch + install the latest sw.js NOW, so
 * the new build's worker is already `waiting` by the time the deferred reload
 * fires and the SKIP_WAITING handoff is instant (called at detection time).
 */
function requestServiceWorkerUpdate(): void {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .getRegistration()
    .then((registration) => registration?.update())
    .catch(() => {
      // Best effort — offline or a transient fetch failure; the reload path
      // retries update() itself.
    });
}

/** Resolve the `waiting` worker, following an in-flight install to `installed`. */
function waitForWaitingWorker(
  registration: ServiceWorkerRegistration,
): Promise<ServiceWorker | null> {
  if (registration.waiting) return Promise.resolve(registration.waiting);
  const installing = registration.installing;
  if (!installing) return Promise.resolve(null);
  return new Promise((resolve) => {
    const onStateChange = () => {
      if (installing.state === 'installed') {
        installing.removeEventListener('statechange', onStateChange);
        resolve(registration.waiting ?? installing);
      } else if (installing.state === 'redundant') {
        installing.removeEventListener('statechange', onStateChange);
        resolve(null);
      }
    };
    installing.addEventListener('statechange', onStateChange);
  });
}

/**
 * Reload the page so it lands on the NEWEST deployed build. When a service
 * worker controls the page, a bare `location.reload()` re-serves the OLD
 * precached shell — this helper first installs/activates any newer worker
 * (SKIP_WAITING handshake, bounded by {@link SW_ACTIVATE_DEADLINE_MS}), then
 * reloads; without SW support it reloads directly. Use this instead of
 * `window.location.reload()` for every "reload the app" affordance (error
 * boundaries, the update toast) — a raw reload can revive the exact stale
 * chunks that caused the failure.
 */
export function reloadOntoLatestBuild(): void {
  if ('serviceWorker' in navigator) {
    void reloadThroughServiceWorker();
  } else {
    window.location.reload();
  }
}

/**
 * The SW leg of {@link reloadOntoLatestBuild}: update() → wait for the new
 * worker to reach `waiting` → SKIP_WAITING → reload on `controllerchange`.
 * Every failure branch falls back to a plain reload, and
 * {@link SW_ACTIVATE_DEADLINE_MS} guarantees we never hang.
 */
async function reloadThroughServiceWorker(): Promise<void> {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    window.location.reload();
  };
  const deadline = window.setTimeout(finish, SW_ACTIVATE_DEADLINE_MS);
  try {
    const container = navigator.serviceWorker;
    const registration = await container.getRegistration();
    if (!registration) {
      clearTimeout(deadline);
      finish();
      return;
    }
    try {
      await registration.update();
    } catch {
      // Offline / transient — proceed with whatever worker is already installed.
    }
    const waiting = await waitForWaitingWorker(registration);
    if (!waiting) {
      // No newer worker (SW already current, or none) — a plain reload is safe.
      clearTimeout(deadline);
      finish();
      return;
    }
    container.addEventListener(
      'controllerchange',
      () => {
        clearTimeout(deadline);
        finish();
      },
      { once: true },
    );
    waiting.postMessage({ type: 'SKIP_WAITING' });
  } catch {
    clearTimeout(deadline);
    finish();
  }
}

/**
 * Look for a new build now instead of at the next poll — for stale-chunk recovery,
 * which found one it may not reload onto yet: the update is offered at once and
 * applied at the next quiet moment. "Later" does not silence it: a part of the running
 * build is gone, and only a refresh brings it back. Does nothing while no checker runs.
 */
export function requestVersionCheck(): Promise<void> {
  return checkNow?.(true) ?? Promise.resolve();
}

/**
 * Start the version check. Only runs in production.
 * Call once from main.tsx after app bootstrap.
 *
 * Returns a cleanup function that removes listeners and stops polling, or
 * undefined if version checking was not started.
 */
export function startVersionCheck(
  options?: VersionCheckOptions,
): (() => void) | undefined {
  // Env-gated (VITE_VERSION_CHECK) — on in deployed envs, off locally and in tests.
  if (initialized || !platformConfig.versionCheckEnabled) return;

  const currentBuildId = getCurrentBuildId();
  if (!currentBuildId) return;

  initialized = true;

  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let safetyTimer: ReturnType<typeof setInterval> | null = null;
  let pendingBuildId: string | null = null;
  let toastShownForBuildId: string | null = null;
  let lastActivityAt = Date.now();
  // A critical update's countdown: once started its deadline stands — a later
  // poll never restarts or extends it.
  let criticalBuildId: string | null = null;
  let criticalTimer: ReturnType<typeof setTimeout> | null = null;
  let stopWaitingForOnline: (() => void) | null = null;

  const markActivity = () => {
    lastActivityAt = Date.now();
  };

  // Reloading is "safe" when it won't throw away in-flight work.
  function safeToReload(): boolean {
    // Still on the boot splash: there is no screen, no session and no typed
    // input to lose, so the whole "defer until idle" policy has nothing to
    // protect — and deferring is actively harmful here. `lastActivityAt` starts
    // at the moment this checker is installed, which means a COLD load counts
    // as "active" for the next IDLE_AFTER_MS; a returning user whose cached
    // shell points at chunks the new deployment no longer serves therefore sat
    // on the splash behind a small "Update available" toast, looking like a
    // hang, until they found and pressed Refresh themselves (QA-V3-7).
    if (isAppSplashActive()) return true;
    if (hasUnfinishedWork()) return false; // a hidden tab's open form included
    if (document.visibilityState === 'hidden') return true; // away → invisible reload
    return Date.now() - lastActivityAt >= IDLE_AFTER_MS; // otherwise wait for idle
  }

  function applyReload(buildId: string): void {
    markReloadedFor(buildId);
    pendingBuildId = null;
    toastShownForBuildId = null;
    stopSafetyWatch();
    stopCriticalCountdown();
    if (platformConfig.debugLogging) {
      console.info('[VersionCheck] Applying deferred reload for', buildId);
    }
    reloadOntoLatestBuild();
  }

  function tryPendingReload(): void {
    if (pendingBuildId && safeToReload()) applyReload(pendingBuildId);
  }

  function startSafetyWatch(): void {
    if (safetyTimer) return;
    safetyTimer = setInterval(tryPendingReload, SAFE_RECHECK_MS);
  }

  function stopSafetyWatch(): void {
    if (safetyTimer) {
      clearInterval(safetyTimer);
      safetyTimer = null;
    }
  }

  function stopCriticalCountdown(): void {
    if (criticalTimer) {
      clearTimeout(criticalTimer);
      criticalTimer = null;
    }
    stopWaitingForOnline?.();
    stopWaitingForOnline = null;
  }

  // The deadline passed. Reloading offline would only re-serve the cached old
  // shell, so an offline tab waits for the network and reloads the moment it is back.
  function reloadOnceOnline(buildId: string): void {
    criticalTimer = null;
    if (navigator.onLine === false) {
      const onOnline = () => applyReload(buildId);
      window.addEventListener('online', onOnline, { once: true });
      stopWaitingForOnline = () => window.removeEventListener('online', onOnline);
      return;
    }
    applyReload(buildId);
  }

  function startCriticalCountdown(buildId: string): void {
    if (criticalBuildId) return;
    criticalBuildId = buildId;
    // Nothing to lose (boot splash, a hidden tab without unfinished work): take it now.
    if (
      isAppSplashActive() ||
      (document.visibilityState === 'hidden' && !hasUnfinishedWork())
    ) {
      applyReload(buildId);
      return;
    }
    const reloadAt = Date.now() + CRITICAL_UPDATE_GRACE_MS;
    criticalTimer = setTimeout(() => reloadOnceOnline(buildId), CRITICAL_UPDATE_GRACE_MS);
    if (platformConfig.debugLogging) {
      console.info('[VersionCheck] Critical update detected; reloading at', reloadAt);
    }
    options?.onCriticalUpdate?.({
      buildId,
      reloadAt,
      reloadNow: () => applyReload(buildId),
    });
    // A safe moment before the deadline (idle, the tab hidden) reloads sooner.
    startSafetyWatch();
  }

  /** `asked`: something of this build is already missing, so a snooze does not count. */
  async function checkForUpdate(asked = false): Promise<void> {
    if (criticalBuildId) return; // a critical countdown is running; its deadline stands
    const latest = await fetchVersion();
    if (!(latest && shouldReload(latest, currentBuildId))) return;

    if (alreadyReloadedFor(latest.buildId)) {
      // Reloaded for this deployment already and STILL on the old build —
      // something upstream serves index.html stale. Don't loop.
      console.warn(
        '[VersionCheck] Still on the old build after reloading for',
        latest.buildId,
        '— suppressing further reloads for this deployment.',
      );
      return;
    }

    // New deployment detected — defer the reload until it's safe (idle / hidden).
    pendingBuildId = latest.buildId;

    // Pre-warm: fetch + install the new build's SW in the background now, so
    // the eventual reload handoff (SKIP_WAITING → controllerchange) is instant.
    requestServiceWorkerUpdate();

    // Critical: a countdown instead of the toast — never snoozed, never deferred
    // past its deadline by unfinished work.
    if (isCriticalUpdate(latest)) {
      startCriticalCountdown(latest.buildId);
      return;
    }

    if (!asked && isVersionUpdateSnoozed(latest.buildId)) {
      toastShownForBuildId = null;
    } else if (toastShownForBuildId !== latest.buildId) {
      toastShownForBuildId = latest.buildId;
      options?.onUpdateAvailable?.({
        buildId: latest.buildId,
        reloadNow: () => applyReload(latest.buildId),
        snooze: () => {
          snoozeVersionUpdate(latest.buildId);
          toastShownForBuildId = null;
        },
      });
    }

    if (platformConfig.debugLogging) {
      console.info('[VersionCheck] New deployment detected; will reload when idle…');
    }
    startSafetyWatch();
    tryPendingReload();
  }

  function schedulePoll(): void {
    if (pollTimer) return;
    pollTimer = setInterval(() => void checkForUpdate(), POLL_INTERVAL_MS);
  }

  function stopPoll(): void {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  checkNow = checkForUpdate;

  // Initial check after a short delay (avoid blocking bootstrap).
  const initialCheck = setTimeout(
    () => void checkForUpdate(),
    VERSION_CHECK_INITIAL_DELAY_MS,
  );

  // Poll while the tab is visible.
  schedulePoll();

  const onVisibility = () => {
    if (document.visibilityState === 'visible') {
      // Returned to the tab — re-check and apply any pending reload (a refocus
      // is a natural break point).
      void checkForUpdate();
      schedulePoll();
      tryPendingReload();
    } else {
      stopPoll();
      // Tab hidden — a pending reload is now invisible, so take it.
      tryPendingReload();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  for (const evt of ACTIVITY_EVENTS) {
    window.addEventListener(evt, markActivity, { passive: true });
  }

  return () => {
    clearTimeout(initialCheck);
    stopPoll();
    stopSafetyWatch();
    stopCriticalCountdown();
    document.removeEventListener('visibilitychange', onVisibility);
    for (const evt of ACTIVITY_EVENTS) {
      window.removeEventListener(evt, markActivity);
    }
    checkNow = null;
    initialized = false;
  };
}
