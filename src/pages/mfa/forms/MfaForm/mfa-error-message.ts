import i18n from '@/lib/i18n/i18n.ts';
import { MFA_CODE_WRONG_REASON } from '@/shared/api/mfa-api.ts';
import { apiErrorReason, isHttpError } from '@/shared/errors/HttpError.ts';
import { mapFrontendError } from '@/shared/errors/map-frontend-error.ts';

import { AUTH_KEYS, AUTH_NS } from '../../mfa.constants.ts';

/** clinozy-be's `reason` on the 401 for a first step that is spent or gone: sign in again. */
export const MFA_SESSION_INVALID_REASON = 'mfa_session_invalid';

/** clinozy-be's `reason` on the 429 after too many wrong codes. */
const MFA_LOCKED_REASON = 'mfa_locked';

/**
 * The line a refused second factor shows: a wrong code or a wrong recovery code in its own words,
 * and the lockout with the minutes its `Retry-After` names. Anything else — a server that sends
 * no reason included — falls back to the shared mapping.
 */
export function mfaErrorMessage(error: unknown, recovery: boolean): string {
  const errors = AUTH_KEYS.mfa.errors;
  const t = (key: string, options?: Record<string, unknown>) =>
    i18n.t(key, { ns: AUTH_NS, ...options });
  switch (apiErrorReason(error)) {
    case MFA_CODE_WRONG_REASON:
      return t(recovery ? errors.recoveryWrong : errors.invalidCode);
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
