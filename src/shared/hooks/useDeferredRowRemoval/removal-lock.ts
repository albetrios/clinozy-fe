import { PRODUCT_NAMESPACE } from '@/lib/product-identity.ts';

const lockName = (id: string) => `${PRODUCT_NAMESPACE}-removal:${id}`;

const locks = (): LockManager | undefined =>
  typeof navigator === 'undefined' ? undefined : navigator.locks;

/**
 * Say to this browser's other tabs that this one has the removal in hand, until the returned
 * function is called or the tab dies — the browser lets a dead tab's lock go by itself.
 */
export function holdRemoval(id: string): () => void {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  // A browser that refuses the lock leaves the removal unguarded, never unsent.
  void locks()
    ?.request(lockName(id), () => released)
    .catch(() => undefined);
  return release;
}

/** How old a note is before a browser without Web Locks takes its tab for gone. */
const ABANDONED_AFTER_MS = 60_000;

/**
 * Run `finish` for a noted removal unless another tab still has it in hand.
 *
 * @returns What `finish` resolved to, or `null` when it is another tab's.
 */
export async function claimRemoval<T>(
  { id, at }: { id: string; at: number },
  finish: () => Promise<T>,
): Promise<T | null> {
  const manager = locks();
  if (!manager) return Date.now() - at < ABANDONED_AFTER_MS ? null : finish();
  return manager.request(lockName(id), { ifAvailable: true }, (lock) =>
    lock ? finish() : null,
  );
}
