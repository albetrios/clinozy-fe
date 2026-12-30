import { useEffect, useRef, useState } from 'react';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { APP_KEYS, APP_NS } from '@/shared/app/app.constants.ts';
import { notifyQueryError } from '@/shared/errors/errorHandler.ts';
import { isHttpError } from '@/shared/errors/HttpError.ts';
import {
  hasFailed,
  isNotOpenToRole,
  type LoadFailure,
  loadFailureOf,
  type ReadProgress,
} from '@/shared/errors/load-failure.ts';
import { notify, TOAST_DURATION_MS } from '@/shared/notify/index.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';

/** What the hook reads of a list query (a `useCursorList` or `useAppQuery` result's own names). */
interface ListLoadState<T> extends ReadProgress {
  /** Why the read failed — the reason shown follows it. */
  error: unknown;
  /** Load the list again — "Try again", and the toast's "Retry". */
  refetch: () => void;
  /** The rows the read answers now; `undefined` while it has none. */
  rows: readonly T[] | undefined;
  /** Any read in flight: "Try again" shows it. */
  isFetching: boolean;
}

/** A list as the room shows it. */
export interface ListLoadView<T> {
  /** The read's rows, or the last copy while a read fails with nothing of its own. */
  rows: readonly T[];
  /**
   * The read failed and there is nothing to show: draw `RetryError` in the list's place — still
   * there while it is tried again, so it goes before any skeleton.
   */
  failure: LoadFailure | null;
}

const NO_ROWS: readonly never[] = [];

/** The toast over rows that stay on screen: the reason, and "Retry" where that can help. */
function toastLoadError(error: unknown, listId: string, onRetry: () => void) {
  const id = `list-error:${listId}`;
  if (isNotOpenToRole(error)) {
    notify.info(i18n.t(ERRORS_KEYS.route.forbiddenTitle, { ns: ERRORS_NS }), { id });
    return;
  }
  const answered = isHttpError(error) && error.status > 0;
  notifyQueryError(null, {
    id,
    onRetry,
    message: i18n.t(
      answered ? APP_KEYS.lists.loadErrorServer : APP_KEYS.lists.loadError,
      { ns: APP_NS },
    ),
    duration: TOAST_DURATION_MS.error,
    retryLabel: i18n.t(APP_KEYS.lists.retry, { ns: APP_NS }),
  });
}

/**
 * A room list's load failure (KICKOFF §6.0 List error). With nothing to show it answers
 * `failure`, which the room draws in the list's place — the reason and "Try again" — so a list
 * that could not load never reads as an empty one. With rows on screen — the read's own, or the
 * last ones a read answered — they stay, under one toast that gives the reason and "Retry" for
 * 9,000ms, once per failure. Pair it with the list read's `notifyOnError: false`, so the generic
 * error toast does not say it twice. `listId` keeps one toast per list, replaced, never stacked.
 */
export function useListLoadError<T>(
  read: ListLoadState<T>,
  listId: string,
): ListLoadView<T> {
  const { isError, error, refetch, rows = NO_ROWS, isPending, isFetching } = read;
  const failed = hasFailed(read);
  const toasted = useRef(false);
  const access = useOrganizationStore((state) => state.permissions);
  const [lastCopy, setLastCopy] = useState({ rows, access });
  if (!(isError || isPending) && rows !== lastCopy.rows) setLastCopy({ rows, access });
  // The last copy never stands in for a list the role does not open, nor one read under a role
  // that has changed since.
  const keepsCopy = !isNotOpenToRole(error) && lastCopy.access === access;
  const shown = failed && rows.length === 0 && keepsCopy ? lastCopy.rows : rows;
  const overRows = isError && shown.length > 0;

  useEffect(() => {
    if (!isError) toasted.current = false;
    if (!overRows || toasted.current) return;
    toasted.current = true;
    toastLoadError(error, listId, refetch);
  }, [isError, overRows, error, refetch, listId]);

  return {
    rows: shown,
    failure:
      failed && shown.length === 0
        ? loadFailureOf({ error, onRetry: refetch, isRetrying: isFetching })
        : null,
  };
}
