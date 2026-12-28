import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import type { DrawerSaveState } from '@/shared/components/DrawerFooter/index.ts';
import {
  RECORD_DRAWER_KEYS,
  RECORD_DRAWER_NS,
} from '@/shared/components/RecordDrawer/record-drawer.constants.ts';
import { notifyError } from '@/shared/errors/errorHandler.ts';
import {
  isClientRefusal,
  isEarlierSaveLanded,
  isOutcomeUnknown,
  isRecordChanged,
  isStillInFlight,
} from '@/shared/errors/HttpError.ts';
import { notify } from '@/shared/notify/index.ts';

/** How a failed save goes on. */
export interface SaveFailure {
  /** Save again — the toast's "Retry". */
  retry: () => void;
  /** Read the record again after someone else's save — the toast's "Reload". */
  onStale?: () => void;
  /** The failure in the form's own words, when part of the save did land. */
  message?: string;
}

/** One form's saves, one at a time: where they stand and the one failure toast they share. */
export interface SaveAttempt {
  saveState: DrawerSaveState;
  /** Start a save; `false` while another still runs, and nothing may be sent then. */
  begin: () => boolean;
  /**
   * The save went through. The state stays "saving" for a form that closes on the outcome;
   * `staysOpen` frees one that does not (the lead drawer).
   */
  done: (options?: { staysOpen?: boolean }) => void;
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
 * @param toastId The failure toast's id — one per form; a later failure's adds a number.
 */
export function useSaveAttempt(toastId: string): SaveAttempt {
  const { t } = useTranslation([RECORD_DRAWER_NS, ERRORS_NS]);
  const [saveState, setSaveState] = useState<DrawerSaveState>('idle');
  const running = useRef(false);
  /** The failure toast on screen, by its id; none once it was taken away. */
  const shownId = useRef<string | null>(null);
  const failures = useRef(0);
  const failedBefore = useRef(false);
  const maybeSaved = useRef(false);

  const clearToast = () => {
    if (shownId.current === null) return;
    notify.dismiss(shownId.current);
    shownId.current = null;
  };

  /**
   * The id a failure's toast goes out with. A dismissed id is not used again: Sonner drops a
   * toast raised under one that is still sliding out, and the second failure would say nothing.
   */
  const nextToastId = () => {
    if (shownId.current === null) {
      shownId.current =
        failures.current === 0 ? toastId : `${toastId}-${failures.current}`;
      failures.current += 1;
    }
    return shownId.current;
  };

  // The form closed: a Retry left on screen would save what was discarded.
  useEffect(
    () => () => {
      if (shownId.current === null) return;
      notify.dismiss(shownId.current);
      shownId.current = null;
    },
    [],
  );

  const begin = () => {
    if (running.current) return false;
    running.current = true;
    clearToast();
    setSaveState('saving');
    return true;
  };

  const done = ({ staysOpen = false }: { staysOpen?: boolean } = {}) => {
    running.current = false;
    if (staysOpen) setSaveState('idle');
    failedBefore.current = false;
    maybeSaved.current = false;
  };

  const sayStale = (error: unknown, onStale: (() => void) | undefined) => {
    const options = {
      id: nextToastId(),
      ...(onStale && {
        action: { label: t(ERRORS_KEYS.api.reload, { ns: ERRORS_NS }), onClick: onStale },
      }),
    };
    if (failedBefore.current) {
      notify.error(t(ERRORS_KEYS.api.recordChangedSinceTry, { ns: ERRORS_NS }), options);
    } else {
      // Our own words: the server's detail names a user id and a time.
      notifyError(error, options);
    }
  };

  const fail = (error: unknown, { retry, onStale, message }: SaveFailure) => {
    running.current = false;
    if (isEarlierSaveLanded(error)) {
      setSaveState('landed');
      notifyError(error, { id: nextToastId() });
      return true;
    }
    // `conflict_in_flight` is no refusal: the first send of this save has not answered yet.
    if (isClientRefusal(error) && !isStillInFlight(error)) {
      setSaveState('idle');
      maybeSaved.current = false;
      if (!isRecordChanged(error)) return false;
      sayStale(error, onStale);
      return true;
    }
    failedBefore.current = true;
    if (isOutcomeUnknown(error)) maybeSaved.current = true;
    setSaveState(maybeSaved.current ? 'unsure' : 'failed');
    const words = maybeSaved.current
      ? t(RECORD_DRAWER_KEYS.saveUnsure, { ns: RECORD_DRAWER_NS })
      : (message ?? t(RECORD_DRAWER_KEYS.saveFailed, { ns: RECORD_DRAWER_NS }));
    notify.error(words, {
      id: nextToastId(),
      action: { label: t(ERRORS_KEYS.widget.retry, { ns: ERRORS_NS }), onClick: retry },
    });
    return true;
  };

  const reset = () => {
    if (running.current) return;
    clearToast();
    failedBefore.current = false;
    maybeSaved.current = false;
    setSaveState('idle');
  };

  return { saveState, begin, done, fail, reset };
}
