import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';

import { mapApiError } from './errorHandler.ts';
import { apiErrorReason, isHttpError } from './HttpError.ts';

/** A read that failed with nothing to show, as `RetryError` draws it in place. */
export interface LoadFailure {
  message: string;
  /** Read it again. Absent when reading again cannot help: the member has no access. */
  onRetry?: () => void;
  isRetrying?: boolean;
}

/** The server's plain "you lack the permission" — any other 403 names what is missing. */
const MISSING_PERMISSION = 'missing_permission';

/** Whether a read was refused because the member's role does not open it. */
export function isNotOpenToRole(error: unknown): boolean {
  if (!isHttpError(error) || error.status !== 403) return false;
  const reason = apiErrorReason(error);
  return reason === undefined || reason === MISSING_PERMISSION;
}

/**
 * What stands in place of a list or a record that could not be read: "This page isn’t open to
 * your role" for a refusal, the server's own words for any other 403 (a two-factor step), and
 * "Could not load data." with "Try again" for the rest.
 */
export function loadFailureOf({
  error,
  onRetry,
  isRetrying = false,
}: {
  error: unknown;
  onRetry: () => void;
  isRetrying?: boolean;
}): LoadFailure {
  if (isNotOpenToRole(error)) {
    return { message: i18n.t(ERRORS_KEYS.route.forbiddenTitle, { ns: ERRORS_NS }) };
  }
  if (isHttpError(error) && error.status === 403) return { message: mapApiError(error) };
  return {
    message: i18n.t(ERRORS_KEYS.frontend.query.loadFailed, { ns: ERRORS_NS }),
    onRetry,
    isRetrying,
  };
}

/** What {@link queryFailure} reads of a query (`useAppQuery`'s own names). */
interface FailedRead {
  data: unknown;
  isError: boolean;
  error: unknown;
  isFetching: boolean;
  /** Failures so far: a read tried again is `pending`, and still a failed one until it answers. */
  errorUpdateCount: number;
  refetch: () => unknown;
}

/** Why a read has nothing to show, or `null` — it answered, is on its way, or keeps its last copy. */
export function queryFailure(read: FailedRead): LoadFailure | null {
  if (read.data !== undefined || (!read.isError && read.errorUpdateCount === 0))
    return null;
  return loadFailureOf({
    error: read.error,
    onRetry: () => void read.refetch(),
    isRetrying: read.isFetching,
  });
}
