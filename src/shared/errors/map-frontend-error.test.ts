import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ERRORS_KEYS, ERRORS_NS } from '@/lib/i18n/errors.constants.ts';
import i18n from '@/lib/i18n/i18n.ts';
import { AUTH_KEYS, AUTH_NS } from '@/shared/auth/auth-shell.constants.ts';
import { createOrganizationSchema } from '@/shared/tenancy/my-organizations.ts';

import { AppError } from './AppError.ts';
import { mapApiError } from './errorHandler.ts';
import { FRONTEND_ERROR_CODES } from './frontend-error-codes.ts';
import { HttpError } from './HttpError.ts';
import {
  leadClaimRefusal,
  mapFrontendError,
  resolveKnownFrontendError,
} from './map-frontend-error.ts';

describe('mapFrontendError', () => {
  // Each used to toast its bare code — or, for a storage write that never answered (a CORS
  // refusal, a dropped connection), the raw English "Network request failed".
  it.each([
    [
      FRONTEND_ERROR_CODES.UPLOAD_STORAGE_UNREACHABLE,
      "Couldn't send the file to storage. Check your connection and try again; if it keeps failing, contact support.",
    ],
    [
      FRONTEND_ERROR_CODES.UPLOAD_STORAGE_REJECTED,
      'Storage refused the file. Try uploading it again.',
    ],
    [
      FRONTEND_ERROR_CODES.UPLOAD_NOT_CONFIRMED,
      "The file couldn't be verified after upload. Try uploading it again.",
    ],
    [
      FRONTEND_ERROR_CODES.UPLOAD_INVALID_FILE_NAME,
      "Rename the file and try again: its name can't contain slashes, “..” or control characters.",
    ],
  ])('says the upload failure %s in words', (code, message) => {
    expect(mapFrontendError(new AppError(code, 0, code))).toBe(message);
  });

  // A dismissed device prompt and an authenticator that already holds one of the
  // account's passkeys are the user's own outcomes, not a server failure (AUTH-03).
  it.each([
    [FRONTEND_ERROR_CODES.AUTH_PASSKEY_CANCELLED, 'Passkey registration was cancelled.'],
    [
      FRONTEND_ERROR_CODES.AUTH_PASSKEY_ALREADY_REGISTERED,
      'This device already holds a passkey for your account.',
    ],
  ])('says the passkey outcome %s in words', (code, message) => {
    expect(mapFrontendError(new AppError(code, 400, code))).toBe(message);
  });

  // A write a clinic switch overtook — the fetch client's 401 or an upload stopped before its
  // confirm — used to read "Your session has expired. Please sign in again." (E-1).
  it('says a write the clinic switch overtook was not saved, from either source', () => {
    const notSaved = 'This change was not saved because you switched clinic.';
    const code = FRONTEND_ERROR_CODES.WORKSPACE_SWITCHED;
    expect(mapFrontendError(new AppError(code, 409, code))).toBe(notSaved);
    expect(
      mapFrontendError(
        new HttpError('Workspace switched', 401, '/api/v1/app/x', 'PATCH', {
          error: { reason: code },
        }),
      ),
    ).toBe(notSaved);
  });

  it('maps invalid credentials AppError to localized auth message', () => {
    const err = new AppError(
      FRONTEND_ERROR_CODES.AUTH_INVALID_CREDENTIALS,
      401,
      FRONTEND_ERROR_CODES.AUTH_INVALID_CREDENTIALS,
    );
    expect(mapFrontendError(err)).toBe(
      i18n.t(AUTH_KEYS.login.errors.invalidCredentials, { ns: AUTH_NS }),
    );
  });

  it('maps HttpError invalid_credentials reason to localized message', () => {
    const err = new HttpError('HTTP 401', 401, '/auth/login', 'POST', {
      error: { reason: 'invalid_credentials', detail: 'Bad email or password' },
    });
    expect(mapFrontendError(err)).toBe(
      i18n.t(AUTH_KEYS.login.errors.invalidCredentials, { ns: AUTH_NS }),
    );
  });

  it('says a stale save (record_changed) in our own words, not the server’s detail', () => {
    const err = new HttpError('HTTP 409', 409, '/app/leads/lead_x', 'PATCH', {
      error: {
        reason: 'record_changed',
        detail:
          'This record was changed by usr_kb5tlncpzg38oat3s7nv7 at 2026-10-10T11:45:34.719Z',
      },
    });
    expect(mapFrontendError(err)).toBe(
      i18n.t(ERRORS_KEYS.api.recordChanged, { ns: ERRORS_NS }),
    );
    expect(resolveKnownFrontendError(err)).toBe(
      'Someone else saved this meanwhile. Reload to see their changes, then make yours again.',
    );
  });

  it.each([
    [
      403,
      'missing_permission',
      "You don't have permission to do this. Ask the clinic's owner or an admin.",
    ],
    [
      403,
      'owner_membership_fixed',
      "The clinic owner's roles and status can't be changed. Transfer ownership first.",
    ],
    [
      403,
      'owner_cannot_leave',
      "The clinic owner can't leave. Transfer ownership first.",
    ],
    [
      403,
      'owner_role_fixed',
      "The access of the role the clinic owner holds can't be changed.",
    ],
    [403, 'system_role_fixed', "A preset role can't be renamed or deleted."],
    [403, 'role_locked', "This role's access is fixed and can't be changed."],
    [
      403,
      'organization_read_only',
      "Read-only — this clinic's plan isn't active. Choose a plan to make changes.",
    ],
    [
      409,
      'seat_limit_reached',
      'Your plan has no free seat. Add a seat in Settings › Billing, then invite again.',
    ],
    [409, 'membership_already_exists', 'This person is already in the clinic.'],
    [
      409,
      'organization_slug_exists',
      'That workspace URL is already taken. Choose another one.',
    ],
    [
      400,
      'disposable_email',
      "Use a permanent email address — disposable ones aren't accepted.",
    ],
  ])('says a %i %s in our own words', (status, reason, message) => {
    const err = new HttpError(`HTTP ${status}`, status, '/x', 'POST', {
      error: { reason, detail: "The server's own English" },
    });
    expect(mapFrontendError(err)).toBe(message);
  });

  // A reason or a detail is the server's: a name a plain object inherits is no entry of
  // ours — never "[object Object]", never a throw, just the unknown-reason answer.
  it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'])(
    'reads reason and detail %s as unknown',
    (name) => {
      const err = new HttpError('HTTP 400', 400, '/x', 'POST', {
        error: { reason: name, detail: name },
      });
      expect(resolveKnownFrontendError(err)).toBeUndefined();
      expect(resolveKnownFrontendError(new AppError(name, 400, name))).toBeUndefined();
    },
  );

  it('maps clinozy-be invalid verification code detail to localized message', () => {
    expect(
      resolveKnownFrontendError(new Error('errors:invalidOrExpiredVerificationCode')),
    ).toBe(i18n.t(AUTH_KEYS.login.errors.invalidVerificationCode, { ns: AUTH_NS }));
  });

  // Bug 47: the red box said "Failed to fetch" or "signal is aborted without reason".
  const unreachable = /^Can’t reach .+\. Check the internet connection and try again\.$/;
  it.each([
    ['Chrome offline', new TypeError('Failed to fetch')],
    ['Firefox offline', new TypeError('NetworkError when attempting to fetch resource.')],
    ['Safari offline', new TypeError('Load failed')],
    ['a timeout', new DOMException('signal is aborted without reason', 'AbortError')],
    ['the clients’ own "no answer"', new HttpError('Failed to fetch', 0, '/x', 'POST')],
  ])('says %s in plain words', (_case, error) => {
    expect(mapFrontendError(error)).toMatch(unreachable);
  });

  it.each([
    ['a parser’s complaint', new SyntaxError('Unexpected token < in JSON')],
    ['a bug', new TypeError("Cannot read properties of undefined (reading 'x')")],
    ['a validation of an answer', z.object({ id: z.string() }).safeParse({}).error],
    ['a gateway’s page', new HttpError('Login failed (504)', 504, '/x', 'POST', null)],
  ])('never shows %s', (_case, error) => {
    expect(mapFrontendError(error)).toBe('Something went wrong. Please try again.');
  });

  it('never shows a gateway’s JSON', () => {
    const error = new HttpError('Login failed (502)', 502, '/x', 'POST', {
      status: 'error',
      message: 'Application failed to respond',
    });
    expect(mapFrontendError(error)).toMatch(/^The server is temporarily unavailable/);
    expect(mapApiError(error)).toMatch(/^The server is temporarily unavailable/);
  });

  // Bug 46: the welcome screen printed the error's JSON.
  it('says a validation error by its own message key', () => {
    const { error } = createOrganizationSchema.safeParse({ name: 'x'.repeat(101) });
    expect(mapFrontendError(error)).toBe(
      'Organization name cannot be longer than 100 characters',
    );
  });

  // Bug 49: the server has no Hindi, so its sentence is English there.
  it.each([
    ['verification_code_invalid', 'Invalid or expired verification code.'],
    ['captcha_required', 'The safety check didn’t pass. Press the button again.'],
    ['captcha_invalid', 'The safety check didn’t pass. Press the button again.'],
    [
      'account_not_active',
      'This account isn’t active. Ask your clinic’s owner or an admin.',
    ],
    [
      'login_method_turned_off',
      'This way of signing in is turned off for your account. Use another one.',
    ],
  ])('says the sign-in refusal %s in our own words', (reason, message) => {
    const err = new HttpError('x', 401, '/x', 'POST', {
      error: { reason, detail: "The server's own English" },
    });
    expect(mapFrontendError(err)).toBe(message);
  });

  it('says too many tries in our own words, and keeps other details', () => {
    const refusal = (status: number) =>
      new HttpError('x', status, '/x', 'POST', { error: { detail: 'From the server' } });
    expect(mapFrontendError(refusal(429))).toBe(
      'Too many requests. Please wait a moment and try again.',
    );
    expect(mapFrontendError(refusal(400))).toBe('From the server');
  });
});

describe('lead refusals in plain words (bugs 123, 168, 175)', () => {
  const refusal = (
    reason: string,
    detail: string,
    details?: Record<string, string | number | null>,
  ) =>
    new HttpError(detail, 409, '/api/v1/app/leads', 'POST', {
      error: { code: 'conflict', reason, detail, ...(details && { details }) },
    });
  /** A clock that shows what it was given, so the test sees which parts were read. */
  const clock = {
    dayOf: (instant: string) => instant.slice(0, 10),
    date: (date: string) => `date(${date})`,
    time: (instant: string) => `time(${instant.slice(11, 16)})`,
  };
  const HELD = {
    lead_id: 'lead_a',
    owner_membership_id: 'mem_nidhi',
    owner_name: 'Nidhi Kapoor',
    held_until: '2027-01-04T16:21:37.409Z',
  };

  it('a held lead names the holder and the end of the hold through the clinic clock', () => {
    expect(leadClaimRefusal(refusal('lead_held', 'x', HELD), clock)).toBe(
      'Nidhi Kapoor holds this lead until date(2027-01-04), time(16:21). Try again after that.',
    );
  });

  it('a held lead without a time names the holder; without details it keeps the server’s words', () => {
    expect(
      leadClaimRefusal(refusal('lead_held', 'x', { ...HELD, held_until: null }), clock),
    ).toBe('Nidhi Kapoor holds this lead. Try again when their hold ends.');
    expect(leadClaimRefusal(refusal('lead_held', 'x'), clock)).toBeUndefined();
    expect(mapFrontendError(refusal('lead_held', 'Someone holds this lead'))).toBe(
      'Someone holds this lead',
    );
  });

  it('a closed lead is a closed lead; any other refusal is not the claim’s', () => {
    expect(leadClaimRefusal(refusal('lead_closed', 'x'), clock)).toBe(
      'This lead is closed, so it can’t be claimed. It now shows where it stands.',
    );
    expect(leadClaimRefusal(refusal('lead_not_yours', 'x'), clock)).toBeUndefined();
    // Elsewhere a closed lead keeps the server's own words (a visited lead's status, L8).
    expect(
      mapFrontendError(refusal('lead_closed', 'This lead ended with a clinic visit')),
    ).toBe('This lead ended with a clinic visit');
  });

  it('an open lead elsewhere is named only by its number — no id', () => {
    const message = mapFrontendError(
      refusal('lead_open_exists', 'Anaya already has an open lead, #25', {
        lead_id: 'lead_nam2je03ivegjuc6hltu2',
        lead_number: 25,
      }),
    );
    expect(message).toBe(
      'This person already has an open lead, #25. Carry on in that lead instead.',
    );
    expect(message).not.toContain('lead_');
  });

  it('an eleventh person on a lead is refused in words', () => {
    expect(mapFrontendError(refusal('lead_involved_full', 'full'))).toBe(
      'This lead already has 10 people working on it. Take someone off first.',
    );
  });
});
