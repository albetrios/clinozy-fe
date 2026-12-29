/**
 * Writes the member already pressed Send on that live in this tab only — a chat message or a photo
 * still going out. Leaving the page asks first, and a clinic switch gives a message a moment to go
 * out under the clinic it was written in.
 *
 * `settle` waits for them, also for what is added meanwhile, `atMostMs` at the longest. It is set by
 * `guard-unsent-work.ts`, which loads with the first screen that can hold such a write: a switch
 * ships on the first paint, the waiting does not.
 *
 * `sendHeld` sends what still waits behind an Undo (a confirmed removal) at once, under the token
 * the tab has now, and resolves when clinozy-be has answered; `null` when nothing waits. A switch
 * and a sign-out call it before that token goes. Set by the removals themselves
 * (`shared/hooks/useDeferredRowRemoval`), for the same reason.
 *
 * `hurry` sends writes that wait for the one before them at once, as one request: a role's ticks. A
 * switch and a sign-out call it first, so none is left waiting when the token goes. Set by `useRoles`.
 */
export const unsentWork: {
  settle?: (atMostMs: number) => Promise<void> | null;
  sendHeld?: () => Promise<unknown> | null;
  hurry?: () => void;
} = {};

/** Waits for `work` to settle, whatever its outcome, `atMostMs` at the longest. */
export function atMost(work: Promise<unknown>, atMostMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, atMostMs);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    work.then(done, done);
  });
}
