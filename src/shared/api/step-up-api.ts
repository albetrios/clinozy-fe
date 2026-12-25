import { z } from 'zod';

import { API_BASE_PATH } from '@/core/config/constants.ts';
import { apiClient } from '@/core/http/fetch-client.ts';
import { parseListTolerant } from '@/lib/parse-list-tolerant.ts';
import { apiErrorReason, HttpError } from '@/shared/errors/HttpError.ts';

/**
 * Step-up (re-authentication) API. clinozy-be gates sensitive credential
 * mutations — MFA enrollment, passkey registration, and the destructive
 * revoke/delete family — behind a short "recent step-up" window:
 *
 * - `POST /auth/step-up { password }` — password re-verification.
 * - `POST /auth/step-up { code }` — **bootstrap-only** 6-char email
 *   verification code, accepted only for passwordless accounts with no MFA.
 *   The window it opens can enroll a first factor but never satisfies the
 *   STRONG gate on destructive mutations.
 * - `POST /auth/me/mfa/verify { code }` — TOTP verification; the step-up path
 *   for MFA-enabled accounts (their password/email factors are rejected).
 *
 * All three answer a wrong password/code with **401** — a verdict on the
 * credential, not on the access token — so they are sent with `skip401`.
 * Without it the fetch client's reactive auth layer read the 401 as an expired
 * token: it refreshed, replayed the same wrong code, refreshed again, and after
 * the second rejection called `forceLogout()` on a perfectly live session
 * (QA AUTH-01). The caller (`StepUpDialog`) shows the 401 inline instead.
 */
const AUTH_API = `${API_BASE_PATH}/auth`;

/** A credential check's 401 is the answer, never a cue to refresh and replay. */
const CREDENTIAL_CHECK = { skip401: true } as const;

const authMethodWire = z.object({ id: z.string(), method_type: z.string() });

/** One row of `GET /auth/me/auth-methods` (id + type; rest is UI-irrelevant). */
export interface AuthMethodSummary {
  id: string;
  methodType: string;
}

/** The signed-in user's auth methods — drives which step-up factor to ask for. */
export async function listAuthMethods(): Promise<AuthMethodSummary[]> {
  const res = await apiClient.get<unknown>(`${AUTH_API}/me/auth-methods`);
  return parseListTolerant(authMethodWire, res.data, 'auth methods').map((row) => ({
    id: row.id,
    methodType: row.method_type,
  }));
}

/** Open a step-up window by re-verifying the account password. */
export async function stepUpWithPassword(password: string): Promise<void> {
  await apiClient.post<unknown>(`${AUTH_API}/step-up`, { password }, CREDENTIAL_CHECK);
}

/** Open a bootstrap step-up window with an emailed 6-char verification code. */
export async function stepUpWithEmailCode(code: string): Promise<void> {
  await apiClient.post<unknown>(`${AUTH_API}/step-up`, { code }, CREDENTIAL_CHECK);
}

/** Open a step-up window by verifying a TOTP code (MFA-enabled accounts). */
export async function stepUpWithTotp(code: string): Promise<void> {
  await apiClient.post<unknown>(`${AUTH_API}/me/mfa/verify`, { code }, CREDENTIAL_CHECK);
}

/**
 * clinozy-be's `reason` on the STRONG step-up 403: this session has no window opened with a
 * password or a 2FA code, so the emailed code would be refused too.
 */
export const STRONG_STEP_UP_REQUIRED_REASON = 'strong_step_up_required';

/**
 * clinozy-be's `reason` on the STRONG step-up 403 when the session's window came from a 2FA app
 * added under three days ago: that app cannot confirm a destructive action yet, and an account
 * with 2FA on has no other factor to give — asking again cannot help.
 */
export const SECOND_FACTOR_NOT_SETTLED_REASON = 'second_factor_not_settled';

/** The reasons that mean "confirm it's you, then try again". */
const STEP_UP_REQUIRED_REASONS: ReadonlySet<string> = new Set([
  'recent_step_up_required',
  STRONG_STEP_UP_REQUIRED_REASON,
  SECOND_FACTOR_NOT_SETTLED_REASON,
]);

/**
 * The `detail` of clinozy-be's step-up 403s in each locale it answers in (en, es) — the
 * fallback for a server that sends no `reason` on them.
 */
const STEP_UP_REQUIRED_DETAIL = /step-?up|recent confirmation|confirmación reciente/i;

/**
 * Whether an error is one of clinozy-be's step-up 403s — the signal to open the StepUpDialog
 * and retry the original action. The `reason` decides; the wording is the fallback.
 */
export function isStepUpRequiredError(error: unknown): boolean {
  if (!(error instanceof HttpError) || error.status !== 403) return false;
  const reason = apiErrorReason(error);
  if (reason !== undefined && STEP_UP_REQUIRED_REASONS.has(reason)) return true;
  const detail = (error.data as { error?: { detail?: unknown } } | null | undefined)
    ?.error?.detail;
  return STEP_UP_REQUIRED_DETAIL.test(
    typeof detail === 'string' ? detail : error.message,
  );
}
