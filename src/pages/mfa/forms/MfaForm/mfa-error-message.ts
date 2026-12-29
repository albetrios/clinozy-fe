import i18n from '@/lib/i18n/i18n.ts';
import { MFA_CODE_WRONG_REASON } from '@/shared/api/mfa-api.ts';
import { apiErrorReason, isHttpError } from '@/shared/errors/HttpError.ts';
import { mapFrontendError } from '@/shared/errors/map-frontend-error.ts';

import { AUTH_KEYS, AUTH_NS } from '../../mfa.constants.ts';

/** clinozy-be's `reason` on the 401 for a first step that is spent or gone: sign in again. */
const MFA_SESSION_INVALID_REASON = 'mfa_session_invalid';

/** clinozy-be's `reason` on the 429 after too many wrong codes. */
const MFA_LOCKED_REASON = 'mfa_locked';

/** The safety check is asked before the ticket is read, so its refusals leave the ticket unspent. */
const SAFETY_CHECK_REASONS = new Set(['captcha_required', 'captcha_invalid']);

/**
 * Whether this refusal spent the first step's ticket, so no other code can pass on it. clinozy-be
 * takes one code per ticket, right or wrong: a wrong code, the lock and every other 401 end the
 * sign-in. No answer, a refused body, the route's own rate limit and a server fault may not have
 * reached the ticket — the next code tells.
 */
export function endsTheSignIn(error: unknown): boolean {
  if (!isHttpError(error)) return false;
  const reason = apiErrorReason(error);
  if (reason === MFA_LOCKED_REASON) return true;
  return error.status === 401 && !(reason && SAFETY_CHECK_REASONS.has(reason));
}

/**
 * The line a refused second factor shows: a wrong code, a first step that is gone, and the lockout
 * with the minutes its `Retry-After` names, in their own words. Anything else — a server that sends
 * no reason included — falls back to the shared mapping.
 */
export function mfaErrorMessage(error: unknown): string {
  const errors = AUTH_KEYS.mfa.errors;
  const t = (key: string, options?: Record<string, unknown>) =>
    i18n.t(key, { ns: AUTH_NS, ...options });
  switch (apiErrorReason(error)) {
    case MFA_CODE_WRONG_REASON:
      return t(errors.invalidCode);
    case MFA_SESSION_INVALID_REASON:
      return t(errors.sessionExpired);
    case MFA_LOCKED_REASON: {
      const seconds = isHttpError(error) ? error.retryAfterSeconds : undefined;
      return seconds
        ? t(errors.lockedRetry, { count: Math.ceil(seconds / 60) })
        : t(errors.locked);
    }
    default:
      return mapFrontendError(error);
  }
}
