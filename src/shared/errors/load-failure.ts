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

/** The server's "your role lacks the permission" — any other reason names what is missing. */
const MISSING_PERMISSION = 'missing_permission';

/** The reason of a 403; undefined for any other error, and for a 403 that gives none. */
function refusalReason(error: unknown): string | undefined {
  return isHttpError(error) && error.status === 403 ? apiErrorReason(error) : undefined;
}

/**
 * Whether a read was refused because the member's role does not open it. A 403 without a reason
 * is not clinozy-be's role gate (a proxy, a firewall): it reads as any failure, to try again.
 */
export function isNotOpenToRole(error: unknown): boolean {
  return refusalReason(error) === MISSING_PERMISSION;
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
  if (refusalReason(error) !== undefined) return { message: mapApiError(error) };
  return {
    message: i18n.t(ERRORS_KEYS.frontend.query.loadFailed, { ns: ERRORS_NS }),
    onRetry,
    isRetrying,
  };
}

/** How far a read has come, in a query's own names. */
export interface ReadProgress {
  isError: boolean;
  isPending: boolean;
  /** Its failures so far. */
  errorUpdateCount: number;
}

/**
 * Whether a read has failed and not answered since. TanStack clears the error of a read without
 * data the moment it is tried again (`pending`, `error: null`): to the screen it is still the
 * failed one, or "Try again" would take the reason, its button and the focus away until it answers.
 */
export function hasFailed({
  isError,
  isPending,
  errorUpdateCount,
}: ReadProgress): boolean {
  return isError || (isPending && errorUpdateCount > 0);
}

/**
 * The {@link ReadProgress.errorUpdateCount} of several reads shown as one: the failures of those
 * still without an answer — one that failed once and has answered since is not a failed read.
 */
export function unansweredFailures(
  ...reads: readonly Pick<ReadProgress, 'isPending' | 'errorUpdateCount'>[]
): number {
  return reads.reduce(
    (sum, read) => sum + (read.isPending ? read.errorUpdateCount : 0),
    0,
  );
}

/** What {@link queryFailure} reads of a query (`useAppQuery`'s own names). */
export interface FailedRead extends ReadProgress {
  data: unknown;
  error: unknown;
  isFetching: boolean;
  refetch: () => unknown;
}

/**
 * Why a read has nothing to show, or `null` — it answered, is on its way for the first time, or
 * keeps its last copy. It stays, `isRetrying`, while the read is tried again ({@link hasFailed}).
 */
export function queryFailure(read: FailedRead): LoadFailure | null {
  if (read.data !== undefined || !hasFailed(read)) return null;
  return loadFailureOf({
    error: read.error,
    onRetry: () => {
      read.refetch();
    },
    isRetrying: read.isFetching,
  });
}
