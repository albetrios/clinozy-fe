import { holdUnfinishedWork } from '@/lib/unfinished-work.ts';
import { getAccessToken } from '@/shared/auth/token.ts';

import { unsentWork } from './unsent-work.ts';

/** The writes on their way: closing the tab asks first while there is one. */
const unsent = new Set<Promise<unknown>>();

/** The ones a clinic switch waits for too. */
const awaitedBySwitch = new Set<Promise<unknown>>();

/**
 * The browser's own "leave this page?" question. Not after a sign-out, here or in another tab: the
 * session is over (its token is gone), and nothing may keep its screen up. Also asked while a box
 * holds kept text (`useKeptDraft`), which lives in memory only.
 */
export function askBeforeLeaving(event: BeforeUnloadEvent): void {
  if (getAccessToken() !== null) event.preventDefault();
}

/**
 * Keeps `sending` in mind until it settles: closing or reloading the tab asks first meanwhile, an
 * automatic app update waits, and a clinic switch waits for it.
 *
 * @param options - `holdsSwitch: false` for work a switch must not wait for: a photo can take
 *   longer than any wait worth having, and the upload tray says what a switch stopped.
 */
export function guardUnsentWork(
  sending: Promise<unknown>,
  { holdsSwitch = true }: { holdsSwitch?: boolean } = {},
): void {
  if (unsent.size === 0) window.addEventListener('beforeunload', askBeforeLeaving);
  unsent.add(sending);
  if (holdsSwitch) awaitedBySwitch.add(sending);
  const release = holdUnfinishedWork();
  const forget = () => {
    release();
    unsent.delete(sending);
    awaitedBySwitch.delete(sending);
    if (unsent.size === 0) window.removeEventListener('beforeunload', askBeforeLeaving);
  };
  sending.then(forget, forget);
}

/** Waits for the unsent work to settle, also what is added meanwhile, `atMostMs` at the longest. */
async function waitForUnsentWork(atMostMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isOver = false;
  const over = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      isOver = true;
      resolve();
    }, atMostMs);
  });
  while (awaitedBySwitch.size > 0 && !isOver) {
    await Promise.race([Promise.allSettled(awaitedBySwitch), over]);
  }
  clearTimeout(timer);
}

unsentWork.settle = (atMostMs) =>
  awaitedBySwitch.size === 0 ? null : waitForUnsentWork(atMostMs);
