import { API_BASE_PATH, API_ENDPOINTS, HTTP } from '@/core/config/constants.ts';
import { platformConfig } from '@/core/config/env.ts';
import { requestLanguage } from '@/lib/i18n/request-language.ts';
import { authCaptchaHeaders } from '@/shared/auth/captcha/auth-captcha-headers.ts';
import {
  endRefusedSession,
  isRefreshUnanswered,
  refreshAccessToken,
  settlePendingRevoke,
} from '@/shared/auth/service.ts';
import { getAccessToken } from '@/shared/auth/token.ts';
import type { AuthTokenResponse, AuthUser } from '@/shared/auth/types.ts';
import { authUserSchema } from '@/shared/auth/types.ts';
import { AppError } from '@/shared/errors/AppError.ts';
import { FRONTEND_ERROR_CODES } from '@/shared/errors/frontend-error-codes.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';

import {
  type EmailVerificationCodeInput,
  type EmailVerificationCodeSendResponse,
  emailVerificationCodeSendResponseSchema,
  type LoginInput,
  type MfaVerifyInput,
} from './auth-contracts.ts';

const authBase = () => `${platformConfig.apiBaseUrl}${API_BASE_PATH}`;

function mergeAuthHeaders(
  init: RequestInit,
  captchaToken?: string,
  withCaptcha = true,
): Record<string, string> {
  const language = requestLanguage();
  return {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    ...(language ? { 'Accept-Language': language } : undefined),
    ...((withCaptcha ? authCaptchaHeaders(captchaToken) : undefined) ?? {}),
    ...(init.headers as Record<string, string> | undefined),
  };
}

/** An auth endpoint's answer: the response, and its JSON body (`null` when it has none). */
interface AuthAnswer {
  response: Response;
  json: unknown;
}

/**
 * Raw fetch with timeout and credentials for auth endpoints.
 * Does not use apiClient to avoid interceptor recursion.
 *
 * `captcha: false` sends no `X-Captcha-Token` at all, for a route clinozy-be does not
 * captcha-gate. It also leaves the single-use background Turnstile token unspent for
 * the flow that does need it.
 *
 * No answer — offline, a refused connection, none (or half a one) within the timeout — throws an
 * {@link HttpError} with status 0, as `core/http/fetch-client.ts` does, never the browser's own
 * error. A refusal whose body is not JSON (a gateway's page) reads as `null`; a success that is not
 * (a network's own sign-in page) is no success, and throws with its status.
 */
async function authFetch(
  url: string,
  init: RequestInit & { timeout?: number; captchaToken?: string; captcha?: false } = {},
): Promise<AuthAnswer> {
  const { timeout = HTTP.TIMEOUT, captchaToken, captcha, ...rest } = init;
  // A sign-out the login screen's boot is still finishing goes first: its refresh answer sets the
  // refresh cookie, and must not land after this request's (see `settlePendingRevoke`).
  await settlePendingRevoke();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  // Never the query: the OAuth callback's holds the sign-in `code`.
  const path = url.split('?', 1)[0] ?? '';
  const method = rest.method ?? 'GET';
  let foreign = false;
  let response: Response;
  let json: unknown;
  try {
    response = await fetch(url, {
      ...rest,
      credentials: 'include',
      signal: controller.signal,
      headers: mergeAuthHeaders(rest, captchaToken, captcha !== false),
    });
    json = await response.json().catch((error: unknown) => {
      if (!(error instanceof SyntaxError)) throw error;
      foreign = true;
      return null;
    });
  } catch (error) {
    throw new HttpError((error as Error).message, 0, path, method);
  } finally {
    clearTimeout(timeoutId);
  }
  // A 204 has no body; every other success of clinozy-be's is JSON.
  if (foreign && response.ok && response.status !== 204) {
    throw new HttpError('Expected JSON response', response.status, path, method);
  }
  return { response, json };
}

/** How often a request may go out again because its token was replaced while it was on its way. */
const MAX_TOKEN_REPLAYS = 2;

/**
 * {@link authFetch} as the signed-in person. clinozy-be keeps one live access token per session, so
 * another tab's refresh retires the one this tab holds: a `401` renews it (the one shared refresh)
 * and sends the request again, as `apiClient` does: with this tab's newer token when it has one
 * already, as unreachable (status 0) when the renewal gets no answer, and ending the session when
 * the server refuses it.
 */
async function authFetchSignedIn(
  url: string,
  init: RequestInit,
  accessToken: string,
): Promise<AuthAnswer> {
  let token = accessToken;
  for (let replay = 0; ; replay += 1) {
    const answer = await authFetch(url, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string>),
        Authorization: `Bearer ${token}`,
      },
    });
    if (answer.response.status !== 401 || replay === MAX_TOKEN_REPLAYS) return answer;
    if (getAccessToken() === token || getAccessToken() === null) {
      try {
        await refreshAccessToken();
      } catch (error) {
        if (isRefreshUnanswered(error)) {
          // The 401 before the renewal refused it: nothing was saved.
          throw new HttpError((error as Error).message, 0, url, init.method ?? 'GET', {
            error: { reason: FRONTEND_ERROR_CODES.REQUEST_NOT_SENT },
          });
        }
        endRefusedSession(error);
        return answer;
      }
    }
    const renewed = getAccessToken();
    if (renewed === null || renewed === token) return answer;
    token = renewed;
  }
}

/** Unwrap the clinozy-be `{ data, meta }` envelope; pass a bare body through. */
function unwrapEnvelope(json: unknown): unknown {
  if (json && typeof json === 'object' && 'data' in json) {
    return (json as { data: unknown }).data;
  }
  return json;
}

/** Human error message from the clinozy-be error envelope or a bare `{ message }`. */
function errorMessage(json: unknown, fallback: string): string {
  const j = json as
    { error?: { detail?: string; reason?: string }; message?: string } | null | undefined;
  return j?.error?.detail ?? j?.error?.reason ?? j?.message ?? fallback;
}

/**
 * Throw the refusal as an {@link HttpError} — status, body and `Retry-After` kept — so a
 * screen can branch on the server's machine reason (`apiErrorReason`) and name its wait.
 */
function throwOnNotOk(
  response: Response,
  json: unknown,
  fallback: string,
  method = 'POST',
): never {
  const retryAfter = Number.parseInt(response.headers.get('Retry-After') ?? '', 10);
  throw new HttpError(
    errorMessage(json, fallback),
    response.status,
    // Never the query: the OAuth callback's holds the sign-in `code`, and an error reporter keeps the URL.
    response.url.split('?', 1)[0] ?? '',
    method,
    json,
    Number.isFinite(retryAfter) ? retryAfter : undefined,
  );
}

/**
 * Extract the access token from a token response. Tolerant of the clinozy-be shape
 * (`{ data: { access_token } }`, snake_case + enveloped) and a bare
 * `{ accessToken }`; surfaces the MFA-required branch as a clear error.
 */
function extractAccessToken(
  { response, json }: AuthAnswer,
  fallback: string,
): AuthTokenResponse {
  const payload = unwrapEnvelope(json) as
    | { access_token?: string; accessToken?: string; mfa_required?: boolean }
    | null
    | undefined;
  if (payload?.mfa_required) {
    throw new AppError(
      FRONTEND_ERROR_CODES.AUTH_MFA_UNSUPPORTED,
      401,
      FRONTEND_ERROR_CODES.AUTH_MFA_UNSUPPORTED,
    );
  }
  const token = payload?.access_token ?? payload?.accessToken;
  if (typeof token !== 'string' || token.length === 0) {
    // A success that is not ours (a network's own page): never shown as it is.
    throw new HttpError(
      fallback,
      response.status,
      response.url.split('?', 1)[0] ?? '',
      'POST',
    );
  }
  return { accessToken: token };
}

/**
 * Thrown by {@link authApi.login} when the account has MFA enabled: the caller
 * must collect a second factor and call {@link authApi.mfaVerify} with the
 * carried `mfaSessionToken` (it is NOT an access token).
 */
export class MfaRequiredError extends Error {
  readonly mfaSessionToken: string;
  constructor(mfaSessionToken: string) {
    super('mfa_required');
    this.name = 'MfaRequiredError';
    this.mfaSessionToken = mfaSessionToken;
  }
}

function parseMfaRequired(json: unknown): MfaRequiredError | null {
  const payload = unwrapEnvelope(json) as {
    mfa_required?: boolean;
    mfa_session_token?: string;
  } | null;
  if (payload?.mfa_required && typeof payload.mfa_session_token === 'string') {
    return new MfaRequiredError(payload.mfa_session_token);
  }
  return null;
}

export const authApi = {
  login: async (data: LoginInput, captchaToken?: string): Promise<AuthTokenResponse> => {
    const { response, json } = await authFetch(
      `${authBase()}${API_ENDPOINTS.AUTH.LOGIN}`,
      {
        method: 'POST',
        body: JSON.stringify(data),
        captchaToken,
      },
    );
    if (!response.ok) throwOnNotOk(response, json, `Login failed (${response.status})`);
    const mfa = parseMfaRequired(json);
    if (mfa) throw mfa;
    return extractAccessToken(
      { response, json },
      `Authentication failed (${response.status})`,
    );
  },

  mfaVerify: async (
    data: MfaVerifyInput,
    mfaSessionToken: string,
  ): Promise<AuthTokenResponse> => {
    const secondFactor = data.useRecoveryCode
      ? { recovery_code: data.code }
      : { totp_code: data.code };
    const { response, json } = await authFetch(
      `${authBase()}${API_ENDPOINTS.AUTH.MFA_LOGIN}`,
      {
        method: 'POST',
        body: JSON.stringify({ mfa_session_token: mfaSessionToken, ...secondFactor }),
      },
    );
    if (!response.ok)
      throwOnNotOk(response, json, `MFA verify failed (${response.status})`);
    return extractAccessToken(
      { response, json },
      `Authentication failed (${response.status})`,
    );
  },

  me: async (token: string): Promise<AuthUser> => {
    const { response, json } = await authFetch(`${authBase()}${API_ENDPOINTS.AUTH.ME}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok)
      throwOnNotOk(response, json, `Failed to load profile (${response.status})`, 'GET');
    const u = unwrapEnvelope(json) as Record<string, unknown>;
    const joined = [u.first_name, u.last_name].filter(Boolean).join(' ');
    return authUserSchema.parse({
      id: u.id,
      email: u.email,
      role: (u.role as string | undefined) ?? 'user',
      name: (u.name as string | undefined) ?? (joined.length > 0 ? joined : undefined),
      avatarUrl: (u.avatarUrl ?? u.avatar_url ?? undefined) as string | undefined,
      organizationId: (u.organizationId ??
        (u.personal_organization as { id?: string } | null | undefined)?.id ??
        undefined) as string | undefined,
    });
  },

  updateProfile: async (
    input: {
      /** Explicit split name — preferred (onboarding collects these directly). */
      firstName?: string;
      lastName?: string;
      /** Single-field display name — split on the first space (settings ProfileForm). */
      name?: string;
      jobTitle?: string;
    },
    token: string,
  ): Promise<void> => {
    // clinozy-be `PATCH /users/me` expects snake_case keys and models the display
    // name as first_name + last_name (there is no single `name` column). Explicit
    // firstName/lastName map 1:1; a single-field `name` is split on the first space.
    const body: {
      first_name?: string;
      last_name?: string | null;
      job_title?: string;
    } = {};
    if (input.firstName !== undefined || input.lastName !== undefined) {
      if (input.firstName !== undefined) body.first_name = input.firstName.trim();
      if (input.lastName !== undefined) body.last_name = input.lastName.trim() || null;
    } else if (input.name !== undefined) {
      const trimmed = input.name.trim();
      const firstSpace = trimmed.indexOf(' ');
      body.first_name = firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace);
      // A single-token name clears last_name; the rest (after the first space) is the surname.
      body.last_name = firstSpace === -1 ? null : trimmed.slice(firstSpace + 1).trim();
    }
    if (input.jobTitle !== undefined) {
      body.job_title = input.jobTitle;
    }
    const { response, json } = await authFetchSignedIn(
      `${authBase()}${API_ENDPOINTS.AUTH.ME}`,
      { method: 'PATCH', body: JSON.stringify(body) },
      token,
    );
    if (!response.ok) {
      throwOnNotOk(response, json, `Profile update failed (${response.status})`, 'PATCH');
    }
  },

  /**
   * Permanently delete the caller's account (clinozy-be `DELETE /users/me`). The
   * caller is responsible for tearing down the local session afterward
   * (`forceLogout`) — the refresh cookie/session is invalidated server-side.
   */
  deleteAccount: async (token: string): Promise<void> => {
    const { response, json } = await authFetchSignedIn(
      `${authBase()}${API_ENDPOINTS.AUTH.ME}`,
      { method: 'DELETE' },
      token,
    );
    if (!response.ok) {
      throwOnNotOk(
        response,
        json,
        `Account deletion failed (${response.status})`,
        'DELETE',
      );
    }
  },

  /**
   * Stamp the caller's onboarding as complete (idempotent). Called when the wizard
   * finishes so the next `me/context` reports `onboarding_completed: true` and the
   * post-login resolver routes to the workspace instead of back into onboarding.
   */
  completeOnboarding: async (token: string): Promise<void> => {
    const { response, json } = await authFetchSignedIn(
      `${authBase()}${API_ENDPOINTS.AUTH.ONBOARDING_COMPLETE}`,
      { method: 'POST' },
      token,
    );
    if (!response.ok) {
      throwOnNotOk(response, json, `Could not complete onboarding (${response.status})`);
    }
  },

  /** List configured social providers — removed; login UI is env-only. */

  /**
   * Ask clinozy-be for the provider's authorize URL. Not captcha-gated: the provider
   * authenticates the user itself, so the request carries no `X-Captcha-Token`.
   */
  oauthStart: async (provider: string): Promise<string> => {
    const { response, json } = await authFetch(
      `${authBase()}/auth/oauth/${encodeURIComponent(provider)}`,
      { method: 'GET', captcha: false },
    );
    if (!response.ok)
      throwOnNotOk(
        response,
        json,
        `Could not start ${provider} sign-in (${response.status})`,
        'GET',
      );
    const data = unwrapEnvelope(json) as { redirect_url?: string; url?: string } | null;
    const redirectUrl = data?.redirect_url ?? data?.url;
    if (typeof redirectUrl !== 'string' || redirectUrl.length === 0) {
      throw new AppError(
        FRONTEND_ERROR_CODES.AUTH_OAUTH_NO_REDIRECT,
        502,
        FRONTEND_ERROR_CODES.AUTH_OAUTH_NO_REDIRECT,
      );
    }
    return redirectUrl;
  },

  /**
   * Forward the provider's `code`+`state` (landed on the SPA's /callback page)
   * to clinozy-be's callback route. The backend consumes the CSRF state (bound to
   * the `oauth_nonce` cookie this XHR carries), exchanges the code, and sets
   * the refresh-session cookie on this response. Throws {@link MfaRequiredError}
   * when the account needs a second factor.
   */
  oauthCallback: async (
    provider: string,
    params: { code: string; state: string },
  ): Promise<AuthTokenResponse> => {
    const query = new URLSearchParams({ code: params.code, state: params.state });
    const { response, json } = await authFetch(
      `${authBase()}/auth/oauth/${encodeURIComponent(provider)}/callback?${query.toString()}`,
    );
    if (!response.ok)
      throwOnNotOk(
        response,
        json,
        `Could not complete ${provider} sign-in (${response.status})`,
        'GET',
      );
    const mfa = parseMfaRequired(json);
    if (mfa) throw mfa;
    return extractAccessToken(
      { response, json },
      `Could not complete ${provider} sign-in (${response.status})`,
    );
  },

  emailVerificationCodeSend: async (
    email: string,
    captchaToken?: string,
  ): Promise<EmailVerificationCodeSendResponse> => {
    const { response, json } = await authFetch(
      `${authBase()}${API_ENDPOINTS.AUTH.EMAIL_CODE_SEND}`,
      {
        method: 'POST',
        body: JSON.stringify({ email }),
        captchaToken,
      },
    );
    if (!response.ok) {
      throwOnNotOk(
        response,
        json,
        `Could not send the verification code (${response.status})`,
      );
    }
    // Carries `debug_verification_code` only under clinozy-be's local/TEST_MODE echo;
    // parse-tolerantly so a normal (code-less) response still resolves to `{}`.
    const parsed = emailVerificationCodeSendResponseSchema.safeParse(
      unwrapEnvelope(json),
    );
    return parsed.success ? parsed.data : {};
  },

  emailLogin: async (
    data: EmailVerificationCodeInput,
    captchaToken?: string,
  ): Promise<AuthTokenResponse> => {
    const { response, json } = await authFetch(
      `${authBase()}${API_ENDPOINTS.AUTH.EMAIL_CODE_LOGIN}`,
      {
        method: 'POST',
        body: JSON.stringify({
          email: data.email,
          code: data.code,
        }),
        captchaToken,
      },
    );
    if (!response.ok)
      throwOnNotOk(response, json, `Email verification failed (${response.status})`);
    const mfa = parseMfaRequired(json);
    if (mfa) throw mfa;
    return extractAccessToken(
      { response, json },
      `Authentication failed (${response.status})`,
    );
  },
};
