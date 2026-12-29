import { useBlocker } from '@tanstack/react-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { getAccessToken } from '@/shared/auth/token.ts';
import {
  ConfirmDialog,
  type ConfirmTestIds,
  isConfirmedWriteRunning,
} from '@/shared/components/ConfirmDialog/index.ts';
import { useHoldUnfinishedWork } from '@/shared/hooks/useHoldUnfinishedWork/index.ts';

import { UNSAVED_CHANGES_KEYS, UNSAVED_CHANGES_NS } from './unsaved-changes.constants.ts';

/** The browser's own steps through its history, as the router names them. */
const HISTORY_STEPS: ReadonlySet<string> = new Set(['BACK', 'FORWARD', 'GO']);

/** A navigation the router asks about: how it goes, and from which page to which. */
interface LeavingStep {
  action: string;
  current: { pathname: string };
  next: { pathname: string };
}

/** Options of {@link useUnsavedChangesGuard}: when to guard, and the prompt's copy. */
export interface UseUnsavedChangesGuardOptions {
  /** When true, in-app navigation, tab close (while signed in) and `confirmDiscard` ask first. */
  when: boolean;
  /**
   * A save runs: the browser's Back and Forward stay put without asking, and closing the tab
   * asks while signed in. Navigation the app starts goes through — the save closes its own surface that way.
   */
  hold?: boolean;
  /** A navigation within the same page keeps the surface and its edits, so it goes through. */
  offPageOnly?: boolean;
  /** Prompt title; defaults to the shared "Discard changes?" copy. */
  title?: string;
  /** Prompt body; defaults to the shared copy. */
  description?: string;
  /** Destructive action label; defaults to "Discard". */
  confirmLabel?: string;
  /** Label that keeps the user where they are; defaults to "Keep editing". */
  cancelLabel?: string;
  /** The prompt's test ids, for a surface whose specs already name them. */
  testIds?: ConfirmTestIds;
}

/**
 * Asks before unsaved changes are thrown away. While `when` is true it blocks
 * SPA navigation (the browser Back included) and the tab's unload, and
 * `confirmDiscard(exit)` guards the surface's OWN exits — a drawer's ×, Cancel,
 * backdrop and Esc — running `exit` at once when there is nothing to lose, or
 * after the user picks Discard. Renders a {@link ConfirmDialog} the caller must
 * mount (`guardDialog`).
 *
 * `when` is read through a ref, so the blocker registers once and always sees
 * the latest committed value; a confirmed discard also lets the navigation its
 * own `exit` starts through, instead of asking a second time. So does an exit a
 * confirm's write starts — a drawer closing after its record was deleted,
 * cancelled or voided was answered by that confirm (L-64: one confirm). Asked
 * while a save was still in flight (× during "Saving…"), the prompt warned
 * about changes that have since landed: once `when` turns false the parked exit
 * goes ahead on its own; a failed save keeps the surface dirty — and the prompt up.
 *
 * The browser's own "Leave site?" (closing or reloading the tab) is asked only while this tab
 * is signed in, the rule `guardUnsentWork` has too. After a sign-out, here or in another tab,
 * nothing can be saved any more and nothing may keep the patient's page up. Whether to ask is
 * read when the browser asks, never kept from a render: the session ends without one.
 *
 * An automatic app update waits for as long as `when` or `hold` is true.
 */
export function useUnsavedChangesGuard({
  when,
  hold = false,
  offPageOnly = false,
  title,
  description,
  confirmLabel,
  cancelLabel,
  testIds,
}: UseUnsavedChangesGuardOptions) {
  const { t } = useTranslation(UNSAVED_CHANGES_NS);
  useHoldUnfinishedWork(when || hold);
  const whenRef = useRef(when);
  const holdRef = useRef(hold);
  const discardedRef = useRef(false);
  const [pendingExit, setPendingExit] = useState<(() => void) | null>(null);

  useLayoutEffect(() => {
    whenRef.current = when;
    holdRef.current = hold;
    // A discard only covers the exit it confirmed: once the surface is clean
    // again (closed, saved or reset) the next change is guarded afresh.
    if (!when) discardedRef.current = false;
  }, [when, hold]);

  const shouldBlockFn = useCallback(
    ({ action, current, next }: LeavingStep) => {
      if (holdRef.current) return HISTORY_STEPS.has(action);
      if (offPageOnly && current.pathname === next.pathname) return false;
      return whenRef.current && !discardedRef.current && !isConfirmedWriteRunning();
    },
    [offPageOnly],
  );

  const shouldAskBeforeUnload = useCallback(
    () => (whenRef.current || holdRef.current) && getAccessToken() !== null,
    [],
  );

  const { proceed, reset, status } = useBlocker({
    shouldBlockFn,
    withResolver: true,
    enableBeforeUnload: shouldAskBeforeUnload,
  });

  const stopped = status === 'blocked';
  // Held, not asked: the step is dropped at once, and the surface stays as it is.
  useEffect(() => {
    if (stopped && hold) reset?.();
  }, [stopped, hold, reset]);
  const routeBlocked = stopped && !hold;
  const open = routeBlocked || pendingExit !== null;

  const confirmDiscard = useCallback((exit: () => void) => {
    if (!whenRef.current || isConfirmedWriteRunning()) {
      exit();
      return;
    }
    setPendingExit(() => exit);
  }, []);

  const handleConfirm = useCallback(() => {
    if (routeBlocked) {
      proceed?.();
      return;
    }
    const exit = pendingExit;
    setPendingExit(null);
    discardedRef.current = true;
    exit?.();
  }, [routeBlocked, proceed, pendingExit]);

  // The save landed under the prompt: nothing is left to discard.
  useEffect(() => {
    if (when || pendingExit === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the parked exit navigates, so it cannot run during render; this reacts once to a save landing
    setPendingExit(null);
    pendingExit();
  }, [when, pendingExit]);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (next) return;
      if (routeBlocked) reset?.();
      setPendingExit(null);
    },
    [routeBlocked, reset],
  );

  const guardDialog = (
    <ConfirmDialog
      open={open}
      onOpenChange={handleOpenChange}
      title={title ?? t(UNSAVED_CHANGES_KEYS.title)}
      description={description ?? t(UNSAVED_CHANGES_KEYS.description)}
      confirmLabel={confirmLabel ?? t(UNSAVED_CHANGES_KEYS.discard)}
      cancelLabel={cancelLabel ?? t(UNSAVED_CHANGES_KEYS.keepEditing)}
      destructive
      testIds={testIds}
      onConfirm={handleConfirm}
    />
  );

  return { guardDialog, isBlocked: open, confirmDiscard };
}
