/**
 * Run `work` in one tab at a time: a Web Lock named `name` holds the same work in this browser's
 * other tabs until it settles. Where the browser has no Web Locks it runs at once, unguarded.
 *
 * `waitMs` bounds the WAIT for another tab — one the system put to sleep with the lock would hold
 * this one for ever — and rejects with a `TimeoutError`; work that has started is never cut short.
 */
export function runInTabLock<T>(
  name: string,
  work: () => Promise<T>,
  { waitMs }: { waitMs?: number } = {},
): Promise<T> {
  if (typeof navigator === 'undefined' || !navigator.locks) return work();
  if (waitMs === undefined) return navigator.locks.request(name, work) as Promise<T>;
  const options = { signal: AbortSignal.timeout(waitMs) };
  return navigator.locks.request(name, options, work) as Promise<T>;
}
