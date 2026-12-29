import { describe, expect, it } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';

import { endsTheSignIn, mfaErrorMessage } from './mfa-error-message.ts';

const refusal = (status: number, reason?: string, retryAfter?: number) =>
  new HttpError(
    'Invalid or expired code',
    status,
    '/x',
    'POST',
    { error: { reason, detail: 'Invalid or expired code' } },
    retryAfter,
  );

describe('mfaErrorMessage', () => {
  it.each([
    [
      'a wrong code',
      refusal(401, 'mfa_code_wrong'),
      /^Wrong code. Please sign in again$/,
    ],
    ['a first step that is gone', refusal(401, 'mfa_session_invalid'), /Session expired/],
    ['a lockout, in minutes', refusal(429, 'mfa_locked', 841), /15 minutes/],
    ['its last minute', refusal(429, 'mfa_locked', 20), /1 minute\b/],
    ['a lockout with no wait named', refusal(429, 'mfa_locked'), /Too many/],
    ['a server without reasons', refusal(401), /Invalid or expired code/],
  ])('words %s', (_case, error, words) => {
    expect(mfaErrorMessage(error)).toMatch(words);
  });

  // clinozy-be reads and deletes the ticket before it checks the code.
  it.each([
    ['a wrong code', refusal(401, 'mfa_code_wrong'), true],
    ['a spent ticket', refusal(401, 'mfa_session_invalid'), true],
    ['the lock', refusal(429, 'mfa_locked', 60), true],
    ['an account turned off', refusal(401, 'account_not_active'), true],
    ['a 401 without a reason', refusal(401), true],
    ['the route’s own rate limit', refusal(429), false],
    ['a missing safety check', refusal(401, 'captcha_required'), false],
    ['a server fault', refusal(500), false],
    ['no answer', refusal(0), false],
    ['another error', new Error('x'), false],
  ])('%s ends the sign-in: %s', (_case, error, ends) => {
    expect(endsTheSignIn(error)).toBe(ends);
  });
});
