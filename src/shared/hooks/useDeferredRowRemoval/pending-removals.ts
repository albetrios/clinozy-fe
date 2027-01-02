import { MutationObserver, type QueryClient } from '@tanstack/react-query';

import { getAccessToken, organizationClaimOf } from '@/shared/auth/token.ts';
import { notifyWriteError, reportError } from '@/shared/errors/errorHandler.ts';
import { notifyDeferredCommit } from '@/shared/notify/notify-deferred.ts';
import { useAuthStore } from '@/shared/store/useAuthStore/index.ts';
import { unsentWork } from '@/shared/tenancy/unsent-work.ts';

import { holdRemoval } from './removal-lock.ts';
import { clearRemovalNote, saveRemovalNote } from './removal-notes.ts';
import {
  type RemovalTarget,
  type RemovalVerdict,
  sendRemoval,
  sendRemovalAgain,
  verdictOf,
} from './removal-request.ts';

/**
 * How long after its confirm a removal may still be sent. Later, someone may have brought the
 * person back meanwhile, so it is only told.
 */
export const SEND_WITHIN_MS = 10 * 60_000;

/** The pause before an unanswered removal is asked for again; coming back online ends it early. */
const ASK_AGAIN_AFTER_MS = 10_000;

/** One confirmed removal and what the screen says about it. */
export interface RemovalSchedule {
  target: RemovalTarget;
  /** The clinic it was confirmed in: it is never sent under another clinic's token. */
  organizationId: string | null;
  pendingMessage: string;
  committedMessage?: string;
  toastId: string;
  delayMs?: number;
  /** Puts the row back: undone, or refused. */
  restore: () => void;
  /**
   * Marks the list old once the removal is over, whatever became of it — and reads it again,
   * unless the session is moving on.
   */
  refresh: (options: { readAgain: boolean }) => void;
  /**
   * What follows a removal that landed (a leave moves on to the next clinic). Skipped when a
   * clinic switch or a sign-out sent it; `isCurrent` turns false when one comes while it runs.
   */
  afterRemoved?: (isCurrent: () => boolean) => Promise<void>;
}

/** A removal between its confirm and its answer. */
interface PendingRemoval {
  organizationId: string | null;
  sendNow: () => void;
  /** Undo it; `false` once it is on its way. */
  undo: () => boolean;
  /** Other tabs may take it over from here on. */
  letGo: () => void;
  /** Settles once nothing more is sent for it: answered, undone, or left to the next start. */
  answered: Promise<void>;
  /** The session is about to move on: nothing may follow the removal on this screen. */
  skipFollowUp: () => void;
}

/** By row id: one removal of a row at a time, whichever screen confirmed it. */
const pending = new Map<string, PendingRemoval>();

/** Whether the token of this moment is the clinic's, as far as it says. */
function isTokenOf(organizationId: string | null): boolean {
  const token = getAccessToken();
  const claim = token === null ? null : organizationClaimOf(token);
  return claim === null || organizationId === null || claim === organizationId;
}

/** Resolves after a pause, or as soon as the browser is back online. */
function untilWorthAskingAgain(): Promise<void> {
  return new Promise((resolve) => {
    const go = () => {
      clearTimeout(timer);
      window.removeEventListener('online', go);
      resolve();
    };
    const timer = setTimeout(go, ASK_AGAIN_AFTER_MS);
    window.addEventListener('online', go);
  });
}

/** Whether this tab still has a session that may send the removal. */
const mayAskAgain = (organizationId: string | null) =>
  getAccessToken() !== null && isTokenOf(organizationId);

/** Make one request and read its outcome; it leaves in the same task as this call. */
async function attempt(
  target: RemovalTarget,
  request: (target: RemovalTarget) => Promise<void>,
): Promise<{ verdict: RemovalVerdict; error?: unknown }> {
  try {
    await request(target);
    return { verdict: 'gone' };
  } catch (error) {
    return { verdict: await verdictOf(error, target), error };
  }
}

/** What else waits in the clinic someone is leaving. */
const othersThan = (leaveId: string, organizationId: string | null) =>
  [...pending.entries()]
    .filter(([id, other]) => id !== leaveId && other.organizationId === organizationId)
    .map(([, other]) => other);

/**
 * Send the removal until clinozy-be answers it, for as long as this tab may send it.
 *
 * @returns `true` once it is done; `false` when the session ended or moved to another clinic
 *   first — its note stays, and the next start in that clinic finishes it.
 * @throws What clinozy-be refused it with, or the last failure when no answer came in time.
 */
async function sendUntilAnswered(
  { target, organizationId }: RemovalSchedule,
  confirmedAt: number,
): Promise<boolean> {
  if (target.kind === 'leave') {
    // Once the person has left, nothing can be removed there any more: what else waits goes first,
    // also what is confirmed while it is on its way. With nothing waiting nothing is awaited.
    let others = othersThan(target.id, organizationId);
    while (others.length > 0) {
      for (const other of others) other.sendNow();
      await Promise.all(others.map((other) => other.answered));
      others = othersThan(target.id, organizationId);
    }
  }
  if (!isTokenOf(organizationId)) return false;
  let { verdict, error } = await attempt(target, sendRemoval);
  while (verdict === 'unanswered') {
    if (!mayAskAgain(organizationId)) return false;
    if (Date.now() - confirmedAt >= SEND_WITHIN_MS) throw error;
    await untilWorthAskingAgain();
    if (!mayAskAgain(organizationId)) return false;
    ({ verdict, error } = await attempt(target, sendRemovalAgain));
  }
  if (verdict === 'refused') throw error;
  return verdict === 'gone';
}

/** The page goes — closed, reloaded, left, or kept by the back/forward cache: send everything. */
function sendAsThePageGoes(): void {
  for (const removal of pending.values()) {
    removal.sendNow();
    removal.letGo();
  }
}

function remember(id: string, removal: PendingRemoval): void {
  if (pending.size === 0) window.addEventListener('pagehide', sendAsThePageGoes);
  pending.set(id, removal);
}

function forget(id: string): void {
  pending.delete(id);
  if (pending.size === 0) window.removeEventListener('pagehide', sendAsThePageGoes);
}

/**
 * Make way for a new removal of the same row: a second confirm starts the Undo window afresh.
 *
 * @returns `false` when the first one is on its way already — its answer is the row's.
 */
export function makeWayForRemoval(id: string): boolean {
  return pending.get(id)?.undo() ?? true;
}

/** Send the removal of one row now, if it still waits behind its Undo. */
export function sendPendingRemoval(id: string): void {
  pending.get(id)?.sendNow();
}

/** Send every removal that still waits behind its Undo. */
export function sendPendingRemovals(): void {
  for (const removal of pending.values()) removal.sendNow();
}

// A clinic switch and a sign-out take the token away: what waits goes out first, and is waited for.
unsentWork.sendHeld = () => {
  if (pending.size === 0) return null;
  const removals = [...pending.values()];
  for (const removal of removals) {
    removal.skipFollowUp();
    removal.sendNow();
  }
  return Promise.all(removals.map((removal) => removal.answered));
};

/**
 * Hold one confirmed removal behind its Undo, then see it through.
 *
 * @remarks
 * - **It lives here, not in the component**: the screen may go, the removal may not. When the
 *   screen goes it is sent at once ({@link sendPendingRemoval}) — all but a leave, which keeps
 *   its Undo (bug 206: Settings closed); when the page goes, on
 *   `pagehide`; on a clinic switch or a sign-out, under the token of the clinic it was confirmed
 *   in (`unsentWork.sendHeld`). Hiding the tab sends nothing: the person comes back to the Undo.
 * - **Noted on the device** from the confirm until clinozy-be has answered, for what no page can
 *   do: a browser that died, an answer that never came (`resume-removals.ts`).
 * - **The write goes through the mutation cache** without a hook of its own (`useAppMutation`):
 *   that hook starts a request some microtasks later and toasts a 404 as a failure. The cache
 *   still reports a refusal, and follows one that questions the person's access.
 * - **A leave goes last**: any other removal of the clinic is sent, and answered, before it. A page
 *   that closes meanwhile leaves the leave itself to the next start.
 * - One removal per row: the caller asks {@link makeWayForRemoval} first.
 */
export function holdRemovalBehindUndo(
  client: QueryClient,
  schedule: RemovalSchedule,
): void {
  const { target, organizationId, restore, refresh, afterRemoved } = schedule;
  const { id } = target;
  const confirmedAt = Date.now();
  const userId = useAuthStore.getState().user?.id;
  let mayFollowUp = true;
  let settleAnswered = () => {};
  const answered = new Promise<void>((resolve) => {
    settleAnswered = resolve;
  });

  if (organizationId && userId) {
    const { kind, reason, seen } = target;
    saveRemovalNote({ id, kind, reason, organizationId, userId, at: confirmedAt, seen });
  }
  const letGo = holdRemoval(id);

  const handle = notifyDeferredCommit({
    pendingMessage: schedule.pendingMessage,
    committedMessage: schedule.committedMessage,
    toastId: schedule.toastId,
    ...(schedule.delayMs === undefined ? {} : { delayMs: schedule.delayMs }),
    onCommit: async () => {
      const sending = sendUntilAnswered(schedule, confirmedAt);
      try {
        const isDone = await new MutationObserver(client, {
          mutationFn: () => sending,
        }).mutate();
        settleAnswered();
        if (!isDone) {
          mayFollowUp = false;
          restore();
          return false;
        }
        clearRemovalNote(id);
        if (mayFollowUp) {
          await afterRemoved?.(() => mayFollowUp).catch((error: unknown) => {
            reportError(error, { scope: 'pending-removals.after-removed' });
          });
        }
        return true;
      } catch (error) {
        settleAnswered();
        clearRemovalNote(id);
        notifyWriteError(error);
        throw error;
      } finally {
        letGo();
        forget(id);
        refresh({ readAgain: mayFollowUp });
      }
    },
    onCancel: () => {
      clearRemovalNote(id);
      letGo();
      forget(id);
      settleAnswered();
      restore();
    },
    onCommitError: restore,
  });
  remember(id, {
    organizationId,
    sendNow: handle.flush,
    undo: handle.cancel,
    letGo,
    answered,
    skipFollowUp: () => {
      mayFollowUp = false;
    },
  });
}
