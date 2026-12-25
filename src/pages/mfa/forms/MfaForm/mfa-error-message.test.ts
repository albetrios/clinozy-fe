import { describe, expect, it } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';

import { mfaErrorMessage } from './mfa-error-message.ts';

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
    ['a wrong code', refusal(401, 'mfa_code_wrong'), false, /^Invalid code/],
    ['a wrong recovery code', refusal(401, 'mfa_code_wrong'), true, /recovery code/i],
    ['a lockout, in minutes', refusal(429, 'mfa_locked', 841), false, /15 minutes/],
    ['its last minute', refusal(429, 'mfa_locked', 20), false, /1 minute\b/],
    ['a lockout with no wait named', refusal(429, 'mfa_locked'), false, /Too many/],
    ['a server without reasons', refusal(401), false, /Invalid or expired code/],
  ])('words %s', (_case, error, recovery, words) => {
    expect(mfaErrorMessage(error, recovery)).toMatch(words);
  });
});
