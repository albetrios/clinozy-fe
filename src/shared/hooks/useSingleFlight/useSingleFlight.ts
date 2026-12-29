import { useCallback, useRef } from 'react';

/** Runs an action unless one under the same key is still running — then the press is dropped. */
export type SingleFlight = (key: string, action: () => Promise<unknown>) => Promise<void>;

/**
 * One press, one message: for a hand-written flow that writes and then says so itself — a toast
 * with an Undo, a step that moves on. `useAppMutation` joins a second press to the request already
 * running, so nothing is written twice, but each call still runs its own "… used · Undo"
 * (fix-lane-eight-edge-cases, bug 95). `disabled={isPending}` lands a render later, so a very
 * fast second press passes it; this lock is taken before the action starts.
 *
 * A form saves through `useDrawerSave` / `useSaveAttempt`, which hold the same lock. The action
 * says its own failure: a rejection only frees the key, and never reaches the caller.
 *
 * @returns The runner. Name the key after what is acted on, so two rows never wait for each other.
 */
export function useSingleFlight(): SingleFlight {
  const running = useRef(new Set<string>());
  return useCallback(async (key, action) => {
    if (running.current.has(key)) return;
    running.current.add(key);
    try {
      await action();
    } catch {
      // Said by the action itself (the write's own toast).
    } finally {
      running.current.delete(key);
    }
  }, []);
}
