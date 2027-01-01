import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { isLikelyI18nKey } from '@/lib/i18n/translate-form-message.ts';
import { AUTH_KEYS, AUTH_NS } from '@/shared/auth/auth-shell.constants.ts';

import { AppError } from './AppError.ts';
import { FRONTEND_ERROR_CODES } from './frontend-error-codes.ts';
import {
  apiErrorDetails,
  apiErrorReason,
  type HttpError,
  isHttpError,
} from './HttpError.ts';

function tErrors(key: string): string {
  return i18n.t(key, { ns: ERRORS_NS });
}

function tAuth(key: string): string {
  return i18n.t(key, { ns: AUTH_NS });
}

const BE_ERROR_DETAIL_TO_AUTH_KEY: Record<string, string> = {
  'errors:invalidOrExpiredVerificationCode':
    AUTH_KEYS.login.errors.invalidVerificationCode,
};

const CODE_TO_AUTH_KEY: Record<string, string> = {
  [FRONTEND_ERROR_CODES.AUTH_INVALID_CREDENTIALS]:
    AUTH_KEYS.login.errors.invalidCredentials,
  invalid_credentials: AUTH_KEYS.login.errors.invalidCredentials,
  verification_code_invalid: AUTH_KEYS.login.errors.invalidVerificationCode,
  [FRONTEND_ERROR_CODES.AUTH_MFA_UNSUPPORTED]: AUTH_KEYS.apiErrors.mfaUnsupported,
  [FRONTEND_ERROR_CODES.AUTH_OAUTH_NO_REDIRECT]: AUTH_KEYS.apiErrors.oauthNoRedirect,
  [FRONTEND_ERROR_CODES.AUTH_PASSKEY_ALREADY_REGISTERED]:
    AUTH_KEYS.apiErrors.passkeyAlreadyRegistered,
  [FRONTEND_ERROR_CODES.AUTH_PASSKEY_CANCELLED]: AUTH_KEYS.apiErrors.passkeyCancelled,
  [FRONTEND_ERROR_CODES.AUTH_PASSKEY_UNAVAILABLE]: AUTH_KEYS.auth.errors.passkeyBackend,
  [FRONTEND_ERROR_CODES.INVITE_INVALID_OR_EXPIRED]:
    AUTH_KEYS.acceptInvite.errors.invalidOrExpired,
  [FRONTEND_ERROR_CODES.MEMBER_ROLE_REQUIRED]:
    ERRORS_KEYS.frontend.organization.roleRequired,
  // The upload flow's own failures (`uploads-api.ts`) — before these, a refused or blocked
  // storage write toasted its bare code, or the raw English "Network request failed".
  [FRONTEND_ERROR_CODES.UPLOAD_STORAGE_UNREACHABLE]:
    ERRORS_KEYS.frontend.upload.storageUnreachable,
  [FRONTEND_ERROR_CODES.UPLOAD_STORAGE_REJECTED]:
    ERRORS_KEYS.frontend.upload.storageRejected,
  [FRONTEND_ERROR_CODES.UPLOAD_NOT_CONFIRMED]: ERRORS_KEYS.frontend.upload.notConfirmed,
  [FRONTEND_ERROR_CODES.UPLOAD_INVALID_FILE_NAME]:
    ERRORS_KEYS.frontend.upload.invalidFileName,
  [FRONTEND_ERROR_CODES.UPLOAD_CONTENT_MISMATCH]:
    ERRORS_KEYS.frontend.upload.contentMismatch,
  [FRONTEND_ERROR_CODES.UPLOAD_EMPTY]: ERRORS_KEYS.frontend.upload.empty,
  [FRONTEND_ERROR_CODES.UPLOAD_NAME_ENDING]: ERRORS_KEYS.frontend.upload.nameEnding,
  [FRONTEND_ERROR_CODES.UPLOAD_TOO_LARGE]: ERRORS_KEYS.frontend.upload.tooLarge,
  [FRONTEND_ERROR_CODES.UPLOAD_TOO_MANY_WAITING]:
    ERRORS_KEYS.frontend.upload.tooManyWaiting,
  [FRONTEND_ERROR_CODES.UPLOAD_TYPE_NOT_ALLOWED]:
    ERRORS_KEYS.frontend.upload.typeNotAllowed,
  // A clinic write held while View-as previews a role (`startViewAsWriteHold`): never sent.
  [FRONTEND_ERROR_CODES.VIEW_AS_READ_ONLY]: ERRORS_KEYS.frontend.viewAs.readOnly,
  // A write a clinic switch overtook (`core/http/fetch-client.ts`, `uploads-api.ts`): it was
  // refused under the token the switch retired, never sent again under the next clinic's — said
  // as such, not as the 401's "Your session has expired" (E-1).
  [FRONTEND_ERROR_CODES.WORKSPACE_SWITCHED]:
    ERRORS_KEYS.frontend.workspaceSwitched.notSaved,
};

/**
 * clinozy-be's `error.reason` on the `403` that refuses a clinic write while the clinic's plan
 * is not active (`plan_access.state` `read_only`).
 */
export const ORGANIZATION_READ_ONLY_REASON = 'organization_read_only';

/**
 * clinozy-be `error.reason` codes said in our own words (the `errors` namespace) instead of the
 * server's English `detail`.
 */
const REASON_TO_ERRORS_KEY: Record<string, string> = {
  record_changed: ERRORS_KEYS.api.recordChanged,
  // A write tried offline (`core/http/fetch-client.ts`): it never left.
  [FRONTEND_ERROR_CODES.REQUEST_NOT_SENT]: ERRORS_KEYS.api.notSent,
  missing_permission: ERRORS_KEYS.api.reasons.missingPermission,
  owner_membership_fixed: ERRORS_KEYS.api.reasons.ownerMembershipFixed,
  owner_cannot_leave: ERRORS_KEYS.api.reasons.ownerCannotLeave,
  owner_role_fixed: ERRORS_KEYS.api.reasons.ownerRoleFixed,
  system_role_fixed: ERRORS_KEYS.api.reasons.systemRoleFixed,
  role_locked: ERRORS_KEYS.api.reasons.roleLocked,
  // The server's own words name its status codes ("… a record that is checked_in").
  transition_not_allowed: ERRORS_KEYS.api.reasons.transitionNotAllowed,
  seat_limit_reached: ERRORS_KEYS.api.reasons.seatLimitReached,
  membership_already_exists: ERRORS_KEYS.api.reasons.membershipAlreadyExists,
  organization_slug_exists: ERRORS_KEYS.api.reasons.organizationSlugExists,
  disposable_email: ERRORS_KEYS.api.reasons.disposableEmail,
  subscription_not_past_due: ERRORS_KEYS.api.reasons.subscriptionNotPastDue,
  no_open_invoice: ERRORS_KEYS.api.reasons.noOpenInvoice,
  default_card_in_use: ERRORS_KEYS.api.reasons.defaultCardInUse,
  subscription_payment_received: ERRORS_KEYS.api.reasons.subscriptionPaymentReceived,
  billing_cycle_fixed: ERRORS_KEYS.api.reasons.billingCycleFixed,
  // Refusals of a sign-in: the page may be in a language the server does not have.
  account_not_active: ERRORS_KEYS.api.reasons.accountNotActive,
  login_method_turned_off: ERRORS_KEYS.api.reasons.loginMethodTurnedOff,
  captcha_required: ERRORS_KEYS.api.reasons.safetyCheckNotPassed,
  captcha_invalid: ERRORS_KEYS.api.reasons.safetyCheckNotPassed,
  // A clinic write refused because the clinic's plan is not active (403). Any other 403 keeps
  // the server's detail or the generic permission message.
  [ORGANIZATION_READ_ONLY_REASON]: ERRORS_KEYS.api.reasons.organizationReadOnly,
};

/**
 * The key `table` holds for `name` as its OWN entry, or `undefined`. `name` is the server's (a
 * reason, a detail), so a plain lookup would find an inherited member for `constructor`,
 * `__proto__` or `toString` and hand a function or an object on as a key.
 */
function ownKey(
  table: Readonly<Record<string, string>>,
  name: string,
): string | undefined {
  return Object.hasOwn(table, name) ? table[name] : undefined;
}

function translateKey(key: string): string {
  if (key.startsWith('frontend.')) {
    return tErrors(key);
  }
  return tAuth(key);
}

function resolveByCode(code: string): string | undefined {
  const authKey = ownKey(CODE_TO_AUTH_KEY, code);
  return authKey ? translateKey(authKey) : undefined;
}

function resolveOAuthNoRedirect(message: string): string | undefined {
  const match = /^Could not start (.+) sign-in \(no redirect URL\)\.$/.exec(message);
  if (!match?.[1]) return undefined;
  return i18n.t(AUTH_KEYS.apiErrors.oauthNoRedirect, {
    ns: AUTH_NS,
    provider: match[1],
  });
}

function resolveI18nKeyMessage(message: string): string | undefined {
  if (!isLikelyI18nKey(message)) return undefined;
  if (i18n.exists(message, { ns: AUTH_NS })) {
    return tAuth(message);
  }
  if (i18n.exists(message, { ns: ERRORS_NS })) {
    return tErrors(message);
  }
  return undefined;
}

function resolveBeErrorDetail(message: string): string | undefined {
  const authKey = ownKey(BE_ERROR_DETAIL_TO_AUTH_KEY, message);
  return authKey ? translateKey(authKey) : undefined;
}

function resolveErrorMessage(message: string): string | undefined {
  return (
    resolveBeErrorDetail(message) ??
    resolveOAuthNoRedirect(message) ??
    resolveI18nKeyMessage(message)
  );
}

/**
 * The most people a lead's team holds besides its owner — clinozy-be's
 * `LEAD_INVOLVED_MEMBERSHIPS_MAX`; an eleventh add is a `409 lead_involved_full`.
 */
export const LEAD_TEAM_LIMIT = 10;

/**
 * A lead refusal said from its `error.details` in the page's language (bug 175): the open lead by
 * its number, the holder by name — never the server's ids or machine times. `undefined` when the
 * refusal carries no details (an older server): its own words are shown then.
 */
function resolveLeadRefusal(error: unknown): string | undefined {
  const details = apiErrorDetails(error);
  switch (apiErrorReason(error)) {
    case 'lead_open_exists':
      return typeof details.lead_number === 'number'
        ? i18n.t(ERRORS_KEYS.api.reasons.leadOpenExists, {
            ns: ERRORS_NS,
            number: details.lead_number,
          })
        : undefined;
    case 'lead_held':
      return typeof details.owner_name === 'string'
        ? i18n.t(ERRORS_KEYS.api.reasons.leadHeldBy, {
            ns: ERRORS_NS,
            owner: details.owner_name,
          })
        : undefined;
    case 'lead_involved_full':
      return i18n.t(ERRORS_KEYS.api.reasons.leadTeamFull, {
        ns: ERRORS_NS,
        max: LEAD_TEAM_LIMIT,
      });
    default:
      return undefined;
  }
}

/** The clock a claim's refusal names the end of a hold with — the clinic's (`useAppClock`). */
export interface LeadRefusalClock {
  /** The calendar date of an instant where the times are read. */
  dayOf: (instant: string) => string;
  /** "9 Oct" — a calendar date. */
  date: (date: string) => string;
  /** "4:00 pm" — an instant's clock time. */
  time: (instant: string) => string;
}

/**
 * A refused claim — the Leads row's, or "Claim it" on a lead's task (bugs 168, 175) — in plain
 * words: who holds the lead and until when, in the clinic's clock (`409 lead_held`), or that the
 * lead is closed (`409 lead_closed`). `undefined` for any other refusal, and for a `lead_held`
 * without its details (an older server), which keep their own words.
 */
export function leadClaimRefusal(
  error: unknown,
  clock: LeadRefusalClock,
): string | undefined {
  const reason = apiErrorReason(error);
  if (reason === 'lead_closed') return tErrors(ERRORS_KEYS.api.reasons.leadClosed);
  if (reason !== 'lead_held') return undefined;
  const { owner_name: owner, held_until: heldUntil } = apiErrorDetails(error);
  if (typeof owner !== 'string') return undefined;
  if (typeof heldUntil !== 'string' || Number.isNaN(Date.parse(heldUntil))) {
    return resolveLeadRefusal(error);
  }
  return i18n.t(ERRORS_KEYS.api.reasons.leadHeld, {
    ns: ERRORS_NS,
    owner,
    date: clock.date(clock.dayOf(heldUntil)),
    time: clock.time(heldUntil),
  });
}

function resolveHttpReason(error: unknown): string | undefined {
  if (!isHttpError(error)) return undefined;
  const body = error.data as { error?: { detail?: string } } | null | undefined;
  const reason = apiErrorReason(error);
  const lead = resolveLeadRefusal(error);
  if (lead) return lead;
  if (reason) {
    const errorsKey = ownKey(REASON_TO_ERRORS_KEY, reason);
    if (errorsKey) return tErrors(errorsKey);
    const fromReason = resolveByCode(reason);
    if (fromReason) return fromReason;
  }
  const detail = body?.error?.detail;
  return typeof detail === 'string' ? resolveBeErrorDetail(detail) : undefined;
}

/**
 * Map a known frontend / auth error code or recognized error message to a localized
 * string. Returns `undefined` when the error should fall through to HTTP handling.
 */
export function resolveKnownFrontendError(error: unknown): string | undefined {
  if (error instanceof AppError) {
    const fromCode = resolveByCode(error.code);
    if (fromCode) return fromCode;
    if (error.message) {
      return resolveErrorMessage(error.message);
    }
  }

  if (isHttpError(error)) {
    const fromReason = resolveHttpReason(error);
    if (fromReason) return fromReason;
    return undefined;
  }

  if (error instanceof Error) {
    return resolveErrorMessage(error.message);
  }

  return undefined;
}

const HTTP_STATUS_KEYS: Record<number, string> = {
  400: ERRORS_KEYS.api.http400,
  401: ERRORS_KEYS.api.http401,
  403: ERRORS_KEYS.api.http403,
  404: ERRORS_KEYS.api.http404,
  409: ERRORS_KEYS.api.http409,
  422: ERRORS_KEYS.api.http422,
  429: ERRORS_KEYS.api.http429,
  500: ERRORS_KEYS.api.http500,
  502: ERRORS_KEYS.api.http502,
  503: ERRORS_KEYS.api.http503,
};

/** The app's words for a refusal the server gave none for. */
export function statusFallbackMessage(status: number): string {
  return tErrors(HTTP_STATUS_KEYS[status] ?? ERRORS_KEYS.api.fallback);
}

/** What the browsers say when `fetch` gets no answer: Chrome, Firefox, Safari. */
const FETCH_FAILURE = /failed to fetch|networkerror|load failed/i;

/** The first message of a zod error, when it is one of our keys. */
function firstIssueMessage(error: Error): string | undefined {
  const issues = (error as { issues?: readonly { message?: unknown }[] }).issues;
  const message = issues?.[0]?.message;
  return typeof message === 'string' ? resolveI18nKeyMessage(message) : undefined;
}

/**
 * The app's words for an error that only speaks the browser's or a library's — "Failed to fetch",
 * "signal is aborted without reason", a parser's complaint, a validation error's JSON — or
 * `undefined` for one whose message is ours to show. Never let those words reach a screen.
 */
export function resolveForeignError(error: unknown): string | undefined {
  if (isHttpError(error)) {
    return error.status === 0 ? tErrors(ERRORS_KEYS.api.unreachable) : undefined;
  }
  // By name: a DOMException is no `Error` in every engine.
  const { name, message } = (error ?? {}) as { name?: unknown; message?: unknown };
  switch (name) {
    case 'AbortError':
    case 'TimeoutError':
    case 'NetworkError':
      return tErrors(ERRORS_KEYS.api.unreachable);
    case 'TypeError':
      return tErrors(
        typeof message === 'string' && FETCH_FAILURE.test(message)
          ? ERRORS_KEYS.api.unreachable
          : ERRORS_KEYS.api.fallback,
      );
    case 'ZodError':
      return firstIssueMessage(error as Error) ?? tErrors(ERRORS_KEYS.api.fallback);
    case 'SyntaxError':
    case 'RangeError':
    case 'ReferenceError':
      return tErrors(ERRORS_KEYS.api.fallback);
    default:
      return undefined;
  }
}

/**
 * The words the server gave for its refusal, if it gave any: clinozy-be always sends them in the
 * `error` envelope. A bare `message` is a gateway's ("Application failed to respond").
 */
export function serverWords(error: HttpError): string | undefined {
  const words = (error.data as { error?: { detail?: unknown } } | null | undefined)?.error
    ?.detail;
  return typeof words === 'string' && words !== '' ? words : undefined;
}

/** User-facing message for inline forms and toasts — prefers locale over raw English. */
export function mapFrontendError(
  error: unknown,
  fallbackKey = ERRORS_KEYS.api.fallback,
): string {
  const known = resolveKnownFrontendError(error) ?? resolveForeignError(error);
  if (known) return known;

  if (isHttpError(error)) {
    // Too many tries is said in the page's language: the server's words add nothing to ours.
    const words = error.status === 429 ? undefined : serverWords(error);
    return words ?? statusFallbackMessage(error.status);
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return tErrors(fallbackKey);
}
