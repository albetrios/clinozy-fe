import { PRODUCT_NAMESPACE } from '@/lib/product-identity.ts';

import { isTabLookedAt } from './desktop.ts';

/**
 * How the tabs of one clinic know that a person is looking at one of them: the tab that is looked
 * at holds a shared Web Lock, which the browser lets go of even when a tab dies. Without Web Locks
 * each tab only knows about itself.
 */
const lockName = (organizationId: string) =>
  `${PRODUCT_NAMESPACE}-looked-at:${organizationId}`;

/** How often a tab that holds its lock looks again whether it is still looked at. */
const RECHECK_MS = 5_000;

/** The checks of this tab's own locks; each resolves once a lock it let go of is really free. */
const ownChecks = new Set<() => Promise<void>>();

/**
 * Holds the clinic's lock whenever this tab is looked at, until the returned function is called.
 *
 * Focus and blur say most of it. Not all: from inside a frame (a payment form) the person leaves
 * for another app without an event in this window, so the tab also looks again every few seconds.
 */
export function holdWhileLookedAt(organizationId: string): () => void {
  if (!navigator.locks) return () => undefined;
  let letGo: (() => void) | null = null;
  let freed = Promise.resolve();

  function follow(): Promise<void> {
    const lookedAt = isTabLookedAt();
    if (lookedAt && !letGo) {
      const held = new Promise<void>((resolve) => {
        letGo = resolve;
      });
      freed = navigator.locks
        .request(lockName(organizationId), { mode: 'shared' }, () => held)
        .catch(() => undefined);
    } else if (!lookedAt && letGo) {
      letGo();
      letGo = null;
    }
    return letGo ? Promise.resolve() : freed;
  }

  void follow();
  ownChecks.add(follow);
  const recheck = setInterval(follow, RECHECK_MS);
  window.addEventListener('focus', follow);
  window.addEventListener('blur', follow);
  document.addEventListener('visibilitychange', follow);
  return () => {
    ownChecks.delete(follow);
    clearInterval(recheck);
    window.removeEventListener('focus', follow);
    window.removeEventListener('blur', follow);
    document.removeEventListener('visibilitychange', follow);
    letGo?.();
  };
}

/** Whether the person is looking at the clinic, in this tab or another one. */
export async function isClinicLookedAt(organizationId: string): Promise<boolean> {
  if (isTabLookedAt()) return true;
  if (!navigator.locks) return false;
  try {
    // This tab's own lock first: it may have missed that the person left.
    await Promise.all([...ownChecks].map((check) => check()));
    const { held = [] } = await navigator.locks.query();
    return held.some((lock) => lock.name === lockName(organizationId));
  } catch {
    return false;
  }
}

/**
 * Whether this tab is the one to show a notice: the first tab that asks gets it and keeps it for as
 * long as it lives, so tabs that read the same notice half a minute apart show it once. A message's
 * `tag` alone only replaces one that is still on screen. Without Web Locks every tab gets it.
 */
export async function claimNotice(noticeId: string): Promise<boolean> {
  if (!navigator.locks) return true;
  return new Promise((resolve) => {
    navigator.locks
      .request(
        `${PRODUCT_NAMESPACE}-notice:${noticeId}`,
        { ifAvailable: true },
        (lock) => {
          resolve(lock !== null);
          // Never settled: the browser frees the lock when the tab is gone.
          return lock ? new Promise<void>(() => undefined) : undefined;
        },
      )
      .catch(() => resolve(true));
  });
}
