import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearAccessToken, setAccessToken } from '@/shared/auth/token.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';

// The REAL fetch client under the 2FA helpers — only the auth service is stubbed (full
// factory, same import-cycle reason as fetch-client.test.ts), so these prove what the
// network and the session see when clinozy-be refuses a code: one request, never a
// refresh, a replay or a sign-out — with a server that answers 401 and one that answers
// 400 / 404.
vi.mock('@/shared/auth/service.ts', () => ({
  forceLogout: vi.fn(),
  isRefreshUnanswered: vi.fn(),
  refreshAccessToken: vi.fn(),
}));
import { forceLogout, refreshAccessToken } from '@/shared/auth/service.ts';

import { confirmMfaEnrollment, disableMfa } from './mfa-api.ts';

function makeJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>) =>
    btoa(JSON.stringify(obj))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/={1,2}$/, '');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.dGVzdHNpZw`;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('2FA helpers over the real fetch client', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetAllMocks();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    setAccessToken(makeJwt({ sub: 'user1', exp: 9999999999 }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearAccessToken();
  });

  it.each([
    [401, { code: 'unauthorized', detail: 'Invalid or expired code' }],
    [400, { code: 'bad_request', reason: 'mfa_code_wrong', detail: 'Wrong code' }],
  ])(
    'a wrong set-up code is one %i — no replay, no refresh, no sign-out',
    async (status, error) => {
      // A fresh Response per call: a replay would read an already-used body.
      fetchMock.mockImplementation(async () => json(status, { error }));

      const refusal = await confirmMfaEnrollment('000000').catch(
        (caught: unknown) => caught,
      );

      expect(refusal).toBeInstanceOf(HttpError);
      expect((refusal as HttpError).status).toBe(status);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(refreshAccessToken).not.toHaveBeenCalled();
      expect(forceLogout).not.toHaveBeenCalled();
    },
  );

  it.each([
    [404, { code: 'not_found', detail: 'Not found' }],
    [401, { code: 'unauthorized', detail: 'MFA method not found' }],
    [401, { code: 'unauthorized', detail: 'Método MFA no encontrado' }],
  ])(
    'a method already gone (%i %o) is "already off" — one DELETE, no sign-out',
    async (status, error) => {
      fetchMock
        .mockResolvedValueOnce(
          json(200, { data: [{ id: 'am_gone' }], meta: { request_id: 'req_list' } }),
        )
        .mockImplementation(async () => json(status, { error }));

      await expect(disableMfa()).resolves.toBe('alreadyOff');

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(refreshAccessToken).not.toHaveBeenCalled();
      expect(forceLogout).not.toHaveBeenCalled();
    },
  );
});
