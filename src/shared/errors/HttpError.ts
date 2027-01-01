import { FRONTEND_ERROR_CODES } from '@/shared/errors/frontend-error-codes.ts';

/**
 * Error thrown by the fetch-based HTTP client for non-2xx responses.
 * Used by reportError and mapApiError instead of axios.isAxiosError.
 */
export class HttpError extends Error {
  public readonly status: number;
  public readonly url: string;
  public readonly method: string;
  /**
   * The response body. Not enumerable: an error reporter copies an error's own fields into
   * its event (Sentry's extraErrorData), and a body may echo what a person typed.
   */
  declare public readonly data: unknown;
  /**
   * The `Retry-After` the server sent, in whole seconds — set on a refusal that named a wait
   * (a 429's rate limit, a 503). The header is the only place clinozy-be puts it, so a screen
   * reads it here rather than from the body.
   */
  public readonly retryAfterSeconds: number | undefined;

  constructor(
    message: string,
    status: number,
    url: string,
    method: string,
    data?: unknown,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
    this.method = method;
    this.retryAfterSeconds = retryAfterSeconds;
    Object.defineProperty(this, 'data', { value: data, enumerable: false });
  }
}

/**
 * Type guard for HTTP errors (fetch client).
 */
export function isHttpError(error: unknown): error is HttpError {
  return error instanceof HttpError;
}

/**
 * The refusal's machine reason — clinozy-be's `error.reason` (`record_changed`,
 * `mfa_required`, …) — or `undefined` when the error carries none.
 * The one reader of it: screens branch on the reason, never on English `detail`.
 */
export function apiErrorReason(error: unknown): string | undefined {
  if (!isHttpError(error)) return undefined;
  const body = error.data as { error?: { reason?: unknown } } | null | undefined;
  const reason = body?.error?.reason;
  return typeof reason === 'string' ? reason : undefined;
}

/**
 * The refusal's facts — clinozy-be's `error.details` (`lead_held`: the lead, its holder and when the
 * hold ends; `lead_open_exists`: the open lead and its number) — or an empty record when it carries
 * none (an older server, another refusal). Only text and number values are kept: a screen words
 * them itself, never showing the server's ids or machine times as they come.
 */
export function apiErrorDetails(
  error: unknown,
): Readonly<Record<string, string | number>> {
  if (!isHttpError(error)) return {};
  const body = error.data as { error?: { details?: unknown } } | null | undefined;
  const details = body?.error?.details;
  if (typeof details !== 'object' || details === null || Array.isArray(details))
    return {};
  const kept: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(details)) {
    if ((typeof value === 'string' && value !== '') || typeof value === 'number') {
      kept[key] = value;
    }
  }
  return kept;
}

/**
 * Whether a write was refused as stale (`409 record_changed`): someone saved the record after
 * the version the write was built on (its `expected_updated_at`), so nothing was overwritten.
 */
export function isRecordChanged(error: unknown): boolean {
  return (
    isHttpError(error) &&
    error.status === 409 &&
    apiErrorReason(error) === 'record_changed'
  );
}

/**
 * Check if an error is a 401 (e.g. for skipping retry or triggering refresh).
 */
export function isUnauthorized(error: unknown): boolean {
  return isHttpError(error) && error.status === 401;
}

/**
 * Whether the server answered and refused (a 4xx): asking again the same way gets the same
 * answer, so the screen says why and keeps the draft, with no Retry. A dropped connection —
 * the fetch client's status 0 — and a 5xx are failures to try again, never a refusal.
 */
export function isClientRefusal(error: unknown): error is HttpError {
  return isHttpError(error) && error.status >= 400 && error.status < 500;
}

/**
 * Whether the server is still running an earlier request sent with the same idempotency key
 * (`409`, code `conflict_in_flight`): that request has not answered yet and may still land.
 */
export function isStillInFlight(error: unknown): boolean {
  if (!isHttpError(error) || error.status !== 409) return false;
  const body = error.data as { error?: { code?: unknown } } | null | undefined;
  return body?.error?.code === 'conflict_in_flight';
}

/**
 * Whether an earlier save of this record had reached the server although its answer was lost: the
 * retry carried the same idempotency key with other values (`422`, code
 * `idempotency_key_reuse`), so clinozy-be wrote nothing this time.
 */
export function isEarlierSaveLanded(error: unknown): boolean {
  if (!isHttpError(error) || error.status !== 422) return false;
  const body = error.data as { error?: { code?: unknown } } | null | undefined;
  return body?.error?.code === 'idempotency_key_reuse';
}

/** A gateway's own answers: the server behind it may have finished the write all the same. */
const GATEWAY_STATUSES = new Set([502, 504]);

/**
 * Whether a failed write may have been saved: no answer came (a dropped connection, a timeout), a
 * gateway answered for the server, the first send is still running, or the answer could not be
 * read. A read that failed inside a save says nothing about the write beside it, so it counts too.
 * False when the request never left ({@link FRONTEND_ERROR_CODES.REQUEST_NOT_SENT}) and
 * when the server itself refused or failed it.
 */
export function isOutcomeUnknown(error: unknown): boolean {
  // A success whose body the contract could not parse: the write is done.
  if (!isHttpError(error)) return error instanceof Error && error.name === 'ZodError';
  if (isStillInFlight(error) || error.method === 'GET') return true;
  if (error.status === 0) {
    return apiErrorReason(error) !== FRONTEND_ERROR_CODES.REQUEST_NOT_SENT;
  }
  return (
    (error.status >= 200 && error.status < 300) || GATEWAY_STATUSES.has(error.status)
  );
}

/**
 * A failure of a save's second request, once its first had landed: whatever became of this one,
 * "Not saved" would be untrue, so it reads as {@link isOutcomeUnknown}. A refusal stays as it is —
 * it says why.
 */
export function afterPartlySaved(error: unknown): unknown {
  if (!isHttpError(error) || (error.status >= 400 && error.status < 500)) return error;
  return new HttpError(error.message, 0, error.url, error.method);
}

/**
 * A failure of the read a save makes before it writes: nothing was sent, so "Not saved" is known.
 * The other end of {@link afterPartlySaved}.
 */
export function beforeAnythingSaved(error: unknown): unknown {
  if (!isHttpError(error)) return error;
  // Below 400: no answer at all, or one that broke off after its head.
  const unanswered = error.status < 400 || GATEWAY_STATUSES.has(error.status);
  return new HttpError(
    error.message,
    unanswered ? 0 : error.status,
    error.url,
    'PATCH',
    unanswered
      ? { error: { reason: FRONTEND_ERROR_CODES.REQUEST_NOT_SENT } }
      : error.data,
  );
}

/**
 * Check if an error is a 404 — the record is unknown or deleted, so asking
 * again won't change it (no retry; "<Record> not found"). Anything else — a
 * dropped connection, a 5xx — is a failure to show, not a missing record.
 */
export function isNotFound(error: unknown): boolean {
  return isHttpError(error) && error.status === 404;
}

/**
 * clinozy-be's `reason` on the 403 that refuses an organization whose security policy requires
 * two-factor authentication to a session that has not proved it (`switch-to-organization`, any
 * route of that organization). Not a refusal of membership: setting up
 * 2FA (or signing in with it) on this session opens the organization.
 */
const ORGANIZATION_MFA_REQUIRED_REASON = 'mfa_required';

/** Whether the error is that 403: the organization's 2FA rule, not a refusal of membership. */
export function isOrganizationMfaRequired(error: unknown): boolean {
  return (
    isHttpError(error) &&
    error.status === 403 &&
    apiErrorReason(error) === ORGANIZATION_MFA_REQUIRED_REASON
  );
}
