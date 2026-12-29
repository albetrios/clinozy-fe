import { PRODUCT_NAMESPACE } from '@/lib/product-identity.ts';

import { isTabLookedAt } from './desktop.ts';

/**
 * How the tabs of one clinic know that a person is looking at one of them: the tab that is looked
 * at holds a shared Web Lock, which the browser lets go of even when a tab dies. Without Web Locks
 * each tab only knows about itself.
 */
const lockName = (organizationId: string) =>
  `${PRODUCT_NAMESPACE}-looked-at:${organizationId}`;

/** Holds the clinic's lock whenever this tab is looked at, until the returned function is called. */
export function holdWhileLookedAt(organizationId: string): () => void {
  if (!navigator.locks) return () => undefined;
  let letGo: (() => void) | null = null;

  function follow() {
    const lookedAt = isTabLookedAt();
    if (lookedAt && !letGo) {
      const held = new Promise<void>((resolve) => {
        letGo = resolve;
      });
      navigator.locks
        .request(lockName(organizationId), { mode: 'shared' }, () => held)
        .catch(() => undefined);
    } else if (!lookedAt && letGo) {
      letGo();
      letGo = null;
    }
  }

  follow();
  window.addEventListener('focus', follow);
  window.addEventListener('blur', follow);
  document.addEventListener('visibilitychange', follow);
  return () => {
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
    const { held = [] } = await navigator.locks.query();
    return held.some((lock) => lock.name === lockName(organizationId));
  } catch {
    return false;
  }
}
