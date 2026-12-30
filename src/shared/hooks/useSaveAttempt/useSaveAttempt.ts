import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import type { DrawerSaveState } from '@/shared/components/DrawerFooter/index.ts';
import {
  RECORD_DRAWER_KEYS,
  RECORD_DRAWER_NS,
} from '@/shared/components/RecordDrawer/record-drawer.constants.ts';
import { notifyError, notifyWriteError } from '@/shared/errors/errorHandler.ts';
import {
  isClientRefusal,
  isEarlierSaveLanded,
  isOutcomeUnknown,
  isRecordChanged,
} from '@/shared/errors/HttpError.ts';
import { runForForm } from '@/shared/hooks/useIsStillAt/index.ts';
import { notify } from '@/shared/notify/index.ts';

/**
 * What a form says instead of the shared words when "Reload" keeps its typing (the contact
 * editor): the shared ones ask to make the changes again.
 */
export interface SaveConflictWords {
  /** Someone else saved the record first. */
  changed: string;
  /** The same after a failed try of this form, which may have been the one saved. */
  sinceTry: string;
  /** An earlier try had landed after all, with other values. */
  landed: string;
}

/** How a failed save goes on. */
export interface SaveFailure {
  /** Save again — the toast's "Retry". */
  retry: () => void;
  /** Read the record again after someone else's save — the toast's "Reload". */
  onStale?: () => void;
  /** The failure in the form's own words, when part of the save did land. */
  message?: string;
  /** This form's own words for a record that changed meanwhile. */
  conflictWords?: SaveConflictWords;
}

/** One form's saves, one at a time: where they stand and the one failure toast they share. */
export interface SaveAttempt {
  saveState: DrawerSaveState;
  /** Start a save; `false` while another still runs, and nothing may be sent then. */
  begin: () => boolean;
  /**
   * The save went through. The state stays "saving" for a form that closes on the outcome;
   * `staysOpen` frees one that does not (the lead drawer). `run` is what the outcome closes, moves
   * and says: when the form has gone meanwhile, `useIsStillAt` holds its moves back (bug 62).
   */
  done: (options?: { staysOpen?: boolean; run?: () => void }) => void;
  /**
   * The save failed. `true` when it has been said here; `false` for a plain refusal (4xx), which
   * the form words itself.
   */
  fail: (error: unknown, failure: SaveFailure) => boolean;
  /** The form put its draft back: the failed save is over, and so is its toast. */
  reset: () => void;
}

/**
 * A form's save attempts (fix-lane-two-edge-cases). Only one save runs at a time, whether it came
 * from the footer or from a toast's Retry, and a new one takes the last failure's toast away — as
 * closing the form does — so no old Retry is left to save the same thing again.
 *
 * What a failure says depends on what is known. The server refused or failed it, or the browser
 * was offline: "Not saved". No answer came: "Not sure it was saved", and it stays unsure until
 * the server says otherwise — a later try that never left proves nothing about the first. The
 * retry of a save that had landed after all, with other values, wrote nothing: "Already saved".
 * A record changed since it was read is someone else's change, unless a try of this form failed
 * before: then it may be the form's own, and nobody is blamed.
 *
 * @param toastId The failure toast's id — one per form, so a second failure replaces the first.
 */
export function useSaveAttempt(toastId: string): SaveAttempt {
  const { t } = useTranslation([RECORD_DRAWER_NS, ERRORS_NS]);
  const [saveState, setSaveState] = useState<DrawerSaveState>('idle');
  const running = useRef(false);
  const toasted = useRef(false);
  const mounted = useRef(true);
  const failedBefore = useRef(false);
  const maybeSaved = useRef(false);

  const clearToast = () => {
    if (!toasted.current) return;
    toasted.current = false;
    notify.dismiss(toastId);
  };

  // The form closed: a Retry left on screen would save what was discarded.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (!toasted.current) return;
      toasted.current = false;
      notify.dismiss(toastId);
    };
  }, [toastId]);

  const begin = () => {
    if (running.current) return false;
    running.current = true;
    clearToast();
    setSaveState('saving');
    return true;
  };

  const done: SaveAttempt['done'] = ({ staysOpen = false, run } = {}) => {
    running.current = false;
    if (staysOpen) setSaveState('idle');
    failedBefore.current = false;
    maybeSaved.current = false;
    if (run) runForForm(mounted.current, run);
  };

  const sayStale = (error: unknown, { onStale, conflictWords }: SaveFailure) => {
    const options = {
      id: toastId,
      ...(onStale && {
        action: { label: t(ERRORS_KEYS.api.reload, { ns: ERRORS_NS }), onClick: onStale },
      }),
    };
    toasted.current = true;
    if (failedBefore.current) {
      const shared = t(ERRORS_KEYS.api.recordChangedSinceTry, { ns: ERRORS_NS });
      notify.error(conflictWords?.sinceTry ?? shared, options);
    } else if (conflictWords) {
      notify.error(conflictWords.changed, options);
    } else {
      // Our own words: the server's detail names a user id and a time.
      notifyError(error, options);
    }
  };

  const fail = (error: unknown, failure: SaveFailure) => {
    const { retry, message, conflictWords } = failure;
    running.current = false;
    if (!mounted.current) {
      // Its form is gone, so there is nothing to retry from: only how it ended.
      notifyWriteError(error);
      return true;
    }
    if (isEarlierSaveLanded(error)) {
      setSaveState('landed');
      toasted.current = true;
      if (conflictWords) notify.error(conflictWords.landed, { id: toastId });
      else notifyError(error, { id: toastId });
      return true;
    }
    // `conflict_in_flight` is no refusal — the first send has not answered yet — nor is a read
    // refused beside the write: both leave the outcome unknown.
    if (isClientRefusal(error) && !isOutcomeUnknown(error)) {
      setSaveState('idle');
      if (!isRecordChanged(error)) {
        // Part of a save in several requests may have landed before the refused one.
        failedBefore.current = true;
        return false;
      }
      sayStale(error, failure);
      return true;
    }
    failedBefore.current = true;
    if (isOutcomeUnknown(error)) maybeSaved.current = true;
    setSaveState(maybeSaved.current ? 'unsure' : 'failed');
    toasted.current = true;
    const words = maybeSaved.current
      ? t(RECORD_DRAWER_KEYS.saveUnsure, { ns: RECORD_DRAWER_NS })
      : (message ?? t(RECORD_DRAWER_KEYS.saveFailed, { ns: RECORD_DRAWER_NS }));
    notify.error(words, {
      id: toastId,
      action: { label: t(ERRORS_KEYS.widget.retry, { ns: ERRORS_NS }), onClick: retry },
    });
    return true;
  };

  const reset = () => {
    if (running.current) return;
    clearToast();
    // Not `failedBefore`: a change found later may still be that try's own.
    maybeSaved.current = false;
    setSaveState('idle');
  };

  return { saveState, begin, done, fail, reset };
}
