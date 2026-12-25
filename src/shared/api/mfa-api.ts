import { z } from 'zod';

import { API_BASE_PATH } from '@/core/config/constants.ts';
import { apiClient } from '@/core/http/fetch-client.ts';
import { isHttpError, isNotFound, isUnauthorized } from '@/shared/errors/HttpError.ts';

const MFA_API = `${API_BASE_PATH}/auth/me/mfa`;

/** clinozy-be's `reason` on the enrol confirm's 400 for a wrong (or replayed) code. */
export const MFA_CODE_WRONG_REASON = 'mfa_code_wrong';

/**
 * clinozy-be's `reason` on the 400 an enrol confirm answers when no set-up is staged any more:
 * past its time, or spent by an earlier wrong code (each staged secret takes one try).
 */
export const MFA_ENROLL_EXPIRED_REASON = 'mfa_enroll_expired';

/**
 * A 401 of these two writes is a verdict on the code or the method, never on the access token.
 * Read as an expired token it was refreshed, replayed twice and ended in a sign-out.
 */
const CREDENTIAL_VERDICT = { skip401: true } as const;

export interface MfaEnrollment {
  secret: string;
  otpauthUri: string;
}
export interface MfaConfirmation {
  recoveryCodes: string[];
}
/** What turning two-factor off found: methods it removed, or none left to remove. */
export type MfaDisableOutcome = 'disabled' | 'alreadyOff';

// clinozy-be names the QR URI `provisioning_uri`; accept the older `otpauth_uri`
// alias too so a version skew never breaks enrollment mid-ceremony.
const enrollWireSchema = z.object({
  secret: z.string(),
  provisioning_uri: z.string().optional(),
  otpauth_uri: z.string().optional(),
});
const confirmWireSchema = z.object({ recovery_codes: z.array(z.string()) });
const mfaMethodWireSchema = z.object({ id: z.string() });

export async function getMfaStatus(): Promise<boolean> {
  const res = await apiClient.get<unknown>(MFA_API);
  return z.array(z.unknown()).parse(res.data).length > 0;
}

export async function beginMfaEnrollment(): Promise<MfaEnrollment> {
  const res = await apiClient.post<unknown>(`${MFA_API}/enroll`, {
    method_type: 'MFA_TOTP',
  });
  const wire = enrollWireSchema.parse(res.data);
  const uri = wire.provisioning_uri ?? wire.otpauth_uri;
  if (!uri) throw new Error('MFA enrollment returned no provisioning URI');
  return { secret: wire.secret, otpauthUri: uri };
}

/**
 * Confirm the set-up with the app's 6-digit code. A refused code is a 400 with its reason
 * ({@link MFA_CODE_WRONG_REASON}, {@link MFA_ENROLL_EXPIRED_REASON}), or a bare 401 from a
 * server that has no reason for it yet. Either way the staged secret is spent.
 */
export async function confirmMfaEnrollment(code: string): Promise<MfaConfirmation> {
  const res = await apiClient.post<unknown>(
    `${MFA_API}/enroll/confirm`,
    { code },
    CREDENTIAL_VERDICT,
  );
  return { recoveryCodes: confirmWireSchema.parse(res.data).recovery_codes };
}

/** `errors:mfaMethodNotFound` in the locales clinozy-be answers in (en, es). */
const METHOD_NOT_FOUND_DETAIL = /method not found|método mfa no encontrado/i;

/**
 * Whether a removal failed because the method is gone already (another tab or device removed it
 * since the list was read): a 404, or the 401 "method not found" of a server that sends no 404.
 */
function isMethodGone(error: unknown): boolean {
  if (isNotFound(error)) return true;
  if (!(isUnauthorized(error) && isHttpError(error))) return false;
  const detail = (error.data as { error?: { detail?: unknown } } | null | undefined)
    ?.error?.detail;
  return typeof detail === 'string' && METHOD_NOT_FOUND_DETAIL.test(detail);
}

/**
 * Disable MFA. clinozy-be has no collection DELETE — each enrolled method is
 * removed by id (`DELETE /auth/me/mfa/:mfa_method_id`, STRONG step-up gated),
 * so list first and delete every enrolled method. A method that is gone counts
 * as off rather than failing; nothing left to remove is `alreadyOff`.
 */
export async function disableMfa(): Promise<MfaDisableOutcome> {
  const res = await apiClient.get<unknown>(MFA_API);
  const methods = z.array(mfaMethodWireSchema).parse(res.data);
  let removed = 0;
  for (const method of methods) {
    try {
      await apiClient.delete<unknown>(
        `${MFA_API}/${encodeURIComponent(method.id)}`,
        CREDENTIAL_VERDICT,
      );
      removed += 1;
    } catch (error) {
      if (!isMethodGone(error)) throw error;
    }
  }
  return removed > 0 ? 'disabled' : 'alreadyOff';
}
