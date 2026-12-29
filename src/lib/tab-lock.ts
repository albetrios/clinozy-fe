/**
 * Run `work` in one tab at a time: a Web Lock named `name` holds the same work in this browser's
 * other tabs until it settles. Where the browser has no Web Locks it runs at once, unguarded.
 */
export function runInTabLock<T>(name: string, work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(name, work) as Promise<T>;
  }
  return work();
}
