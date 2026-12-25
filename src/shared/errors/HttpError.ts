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
