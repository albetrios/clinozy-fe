import { afterEach, describe, expect, it, vi } from 'vitest';

// Mutable so the captcha suite can switch the Turnstile provider on; with no site
// key the captcha resolves to the `dev` provider (captcha enabled, fixed token — sent
// under the test runner only, `testMode`).
const platformConfig = vi.hoisted(() => ({
  apiBaseUrl: '',
  turnstileSiteKey: undefined as string | undefined,
  testMode: true,
}));
vi.mock('@/core/config/env.ts', () => ({ platformConfig }));

// The sign-out a login screen's boot may still be finishing (see `settlePendingRevoke`).
const {
  settlePendingRevoke,
  refreshAccessToken,
  getAccessToken,
  endRefusedSession,
  isRefreshUnanswered,
} = vi.hoisted(() => ({
  settlePendingRevoke: vi.fn(async () => undefined),
  refreshAccessToken: vi.fn(async () => undefined),
  getAccessToken: vi.fn<() => string | null>(() => null),
  endRefusedSession: vi.fn(),
  isRefreshUnanswered: vi.fn(() => false),
}));
vi.mock('@/shared/auth/service.ts', () => ({
  settlePendingRevoke,
  refreshAccessToken,
  endRefusedSession,
  isRefreshUnanswered,
}));
vi.mock('@/shared/auth/token.ts', () => ({ getAccessToken }));

import i18n from '@/lib/i18n/i18n.ts';
import {
  CAPTCHA_TOKEN_HEADER,
  DEV_CAPTCHA_TOKEN,
} from '@/shared/auth/captcha/captcha.constants.ts';
import {
  peekTurnstileToken,
  setTurnstileToken,
} from '@/shared/auth/captcha/turnstile-token-store.ts';
import { apiErrorReason, HttpError } from '@/shared/errors/HttpError.ts';
import { mapFrontendError } from '@/shared/errors/map-frontend-error.ts';

import { authApi, MfaRequiredError } from './auth-api.ts';

describe('authApi refusals', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** The error a call throws when the server answers `body` with `init`. */
  async function refusal(
    call: () => Promise<unknown>,
    body: unknown,
    init: ResponseInit,
  ) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const response = new Response(JSON.stringify(body), init);
        Object.defineProperty(response, 'url', { value: `https://api.test${url}` });
        return response;
      }),
    );
    return call().then(
      () => undefined,
      (error: unknown) => error,
    );
  }

  it('keeps the status, the reason, the wait and the server words', async () => {
    const error = await refusal(
      () => authApi.deleteAccount('token'),
      { error: { reason: 'recent_step_up_required', detail: 'Confirm it is you' } },
      { status: 429, headers: { 'Retry-After': '30' } },
    );
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({
      status: 429,
      method: 'DELETE',
      message: 'Confirm it is you',
      retryAfterSeconds: 30,
    });
    expect(apiErrorReason(error)).toBe('recent_step_up_required');
  });

  it("leaves the OAuth callback's sign-in code out of the error", async () => {
    const error = await refusal(
      () => authApi.oauthCallback('google', { code: 'secret-code', state: 's1' }),
      { error: { detail: 'No' } },
      { status: 400 },
    );
    expect((error as HttpError).url).toMatch(/\/callback$/);
    expect((error as HttpError).url).not.toContain('secret-code');
  });
});

describe('authApi.mfaVerify second factor', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function captureMfaBody(data: {
    code: string;
    useRecoveryCode?: boolean;
  }): Promise<Record<string, unknown>> {
    let body: Record<string, unknown> = {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: RequestInit) => {
        body = JSON.parse(init.body as string) as Record<string, unknown>;
        return new Response(JSON.stringify({ data: { access_token: 'acc' } }), {
          status: 200,
        });
      }),
    );
    await authApi.mfaVerify(data, 'mfa_sess');
    return body;
  }

  it('sends totp_code for an authenticator code', async () => {
    expect(await captureMfaBody({ code: '123456', useRecoveryCode: false })).toEqual({
      mfa_session_token: 'mfa_sess',
      totp_code: '123456',
    });
  });

  it('sends recovery_code when falling back to a recovery code', async () => {
    expect(await captureMfaBody({ code: 'abcd-efgh', useRecoveryCode: true })).toEqual({
      mfa_session_token: 'mfa_sess',
      recovery_code: 'abcd-efgh',
    });
  });
});

describe('authApi after a sign-out the boot is still finishing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    settlePendingRevoke.mockReset().mockImplementation(async () => undefined);
  });

  it('sends a sign-in only once that revoke has finished', async () => {
    // Its refresh answer sets the refresh cookie; landing after the sign-in's,
    // it would put the signed-out session's cookie back over the new one.
    let finishRevoke: () => void = () => {};
    settlePendingRevoke.mockImplementation(
      () =>
        new Promise<undefined>((resolve) => {
          finishRevoke = () => resolve(undefined);
        }),
    );
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: { access_token: 'acc' } }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const signIn = authApi.emailLogin({ email: 'a@b.test', code: 'AB2CD3' });
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    finishRevoke();

    await expect(signIn).resolves.toEqual({ accessToken: 'acc' });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe('authApi.login MFA handoff', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('throws MfaRequiredError carrying the session token when MFA is required', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: { mfa_required: true, mfa_session_token: 'mfa_sess_pw' },
            }),
            { status: 200 },
          ),
      ),
    );
    await expect(
      authApi.login({ email: 'a@b.test', password: 'whatever12' }),
    ).rejects.toBeInstanceOf(MfaRequiredError);
  });
});

describe('authApi.emailLogin MFA handoff', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('throws MfaRequiredError carrying the session token when MFA is required', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: { mfa_required: true, mfa_session_token: 'mfa_sess_123' },
            }),
            { status: 200 },
          ),
      ),
    );
    await expect(
      authApi.emailLogin({ email: 'a@b.test', code: 'AB2CD3' }),
    ).rejects.toMatchObject({
      name: 'MfaRequiredError',
      mfaSessionToken: 'mfa_sess_123',
    });
  });

  it('posts email + code to the email/login route', async () => {
    let body: Record<string, unknown> = {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: RequestInit) => {
        body = JSON.parse(init.body as string) as Record<string, unknown>;
        return new Response(JSON.stringify({ data: { access_token: 'acc' } }), {
          status: 200,
        });
      }),
    );
    await authApi.emailLogin({ email: 'a@b.test', code: 'AB2CD3' });
    expect(body).toEqual({ email: 'a@b.test', code: 'AB2CD3' });
  });
});

describe('authApi.emailVerificationCodeSend', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('surfaces debug_verification_code when clinozy-be echoes it (TEST_MODE)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: {
                message: 'sent',
                expires_in_minutes: 15,
                debug_verification_code: '135790',
              },
            }),
            { status: 200 },
          ),
      ),
    );
    const result = await authApi.emailVerificationCodeSend('a@b.test');
    expect(result.debug_verification_code).toBe('135790');
  });

  it('resolves without a code on a normal (mail-delivered) response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ data: { message: 'sent', expires_in_minutes: 15 } }),
            { status: 200 },
          ),
      ),
    );
    const result = await authApi.emailVerificationCodeSend('a@b.test');
    expect(result.debug_verification_code).toBeUndefined();
  });

  it('throws on a non-2xx response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { detail: 'rate limited' } }), {
            status: 429,
          }),
      ),
    );
    await expect(authApi.emailVerificationCodeSend('a@b.test')).rejects.toThrow(
      'rate limited',
    );
  });
});

describe('authApi.oauthStart redirect URL', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns redirect_url from the clinozy-be OAuth start envelope', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: {
                redirect_url: 'https://github.com/login/oauth/authorize?client_id=x',
              },
            }),
            { status: 200 },
          ),
      ),
    );
    await expect(authApi.oauthStart('github')).resolves.toBe(
      'https://github.com/login/oauth/authorize?client_id=x',
    );
  });

  it('accepts legacy url field when redirect_url is absent', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: { url: 'https://accounts.google.com/o/oauth2/v2/auth' },
            }),
            { status: 200 },
          ),
      ),
    );
    await expect(authApi.oauthStart('google')).resolves.toBe(
      'https://accounts.google.com/o/oauth2/v2/auth',
    );
  });
});

describe('authApi captcha header scope', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    platformConfig.turnstileSiteKey = undefined;
    setTurnstileToken(undefined);
  });

  function stubFetch(body: unknown): () => Record<string, string> {
    let headers: Record<string, string> = {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: RequestInit) => {
        headers = init.headers as Record<string, string>;
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
    return () => headers;
  }

  const oauthStartBody = {
    data: { redirect_url: 'https://accounts.google.com/o/oauth2' },
  };

  // The provider authenticates the user itself, so the OAuth start carries no
  // captcha — not even the token a configured provider would otherwise attach.
  it('starts OAuth without an X-Captcha-Token', async () => {
    const sentHeaders = stubFetch(oauthStartBody);
    await authApi.oauthStart('google');
    expect(sentHeaders()).not.toHaveProperty(CAPTCHA_TOKEN_HEADER);
  });

  it('still sends an X-Captcha-Token on the email code send and login', async () => {
    const sendHeaders = stubFetch({ data: { message: 'sent' } });
    await authApi.emailVerificationCodeSend('a@b.test');
    expect(sendHeaders()).toHaveProperty(CAPTCHA_TOKEN_HEADER, DEV_CAPTCHA_TOKEN);

    const loginHeaders = stubFetch({ data: { access_token: 'acc' } });
    await authApi.emailLogin({ email: 'a@b.test', code: 'ABC123' });
    expect(loginHeaders()).toHaveProperty(CAPTCHA_TOKEN_HEADER, DEV_CAPTCHA_TOKEN);
  });

  // Turnstile tokens are single-use: an OAuth start spending the background
  // token would leave the email flow waiting on a fresh solve for nothing.
  it('leaves the background Turnstile token for the email flow', async () => {
    platformConfig.turnstileSiteKey = 'test-site-key';
    setTurnstileToken('bg-token');

    const oauthHeaders = stubFetch(oauthStartBody);
    await authApi.oauthStart('google');
    expect(oauthHeaders()).not.toHaveProperty(CAPTCHA_TOKEN_HEADER);
    expect(peekTurnstileToken()).toBe('bg-token');

    const sendHeaders = stubFetch({ data: { message: 'sent' } });
    await authApi.emailVerificationCodeSend('a@b.test');
    expect(sendHeaders()).toHaveProperty(CAPTCHA_TOKEN_HEADER, 'bg-token');
    expect(peekTurnstileToken()).toBeUndefined();
  });
});

describe('authApi.oauthCallback code exchange', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('forwards code+state to the provider callback route and returns the access token', async () => {
    let requestedUrl = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown) => {
        requestedUrl = String(url);
        return new Response(JSON.stringify({ data: { access_token: 'oauth-acc' } }), {
          status: 200,
        });
      }),
    );
    await expect(
      authApi.oauthCallback('google', { code: '4/ab+c', state: 'st 1' }),
    ).resolves.toEqual({ accessToken: 'oauth-acc' });
    expect(requestedUrl).toContain('/auth/oauth/google/callback?');
    const query = new URL(requestedUrl, 'http://localhost').searchParams;
    expect(query.get('code')).toBe('4/ab+c');
    expect(query.get('state')).toBe('st 1');
  });

  it('throws MfaRequiredError carrying the session token on the MFA branch', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: { mfa_required: true, mfa_session_token: 'mfa_sess' },
            }),
            { status: 200 },
          ),
      ),
    );
    const attempt = authApi.oauthCallback('google', { code: 'c', state: 's' });
    await expect(attempt).rejects.toBeInstanceOf(MfaRequiredError);
    await attempt.catch((error: unknown) => {
      expect((error as MfaRequiredError).mfaSessionToken).toBe('mfa_sess');
    });
  });

  it('surfaces the backend error detail on a rejected exchange', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ error: { detail: 'OAuth state is invalid or expired.' } }),
            { status: 401 },
          ),
      ),
    );
    await expect(
      authApi.oauthCallback('google', { code: 'c', state: 's' }),
    ).rejects.toThrow('OAuth state is invalid or expired.');
  });
});

describe('authApi.updateProfile wire mapping', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function captureProfileBody(input: {
    firstName?: string;
    lastName?: string;
    name?: string;
    jobTitle?: string;
  }): Promise<Record<string, unknown>> {
    let body: Record<string, unknown> = {};
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init: RequestInit) => {
        body = JSON.parse(init.body as string) as Record<string, unknown>;
        return Response.json({ data: {} });
      }),
    );
    await authApi.updateProfile(input, 'token');
    return body;
  }

  it('maps explicit firstName/lastName 1:1 to first_name/last_name', async () => {
    expect(await captureProfileBody({ firstName: 'Ada', lastName: 'Lovelace' })).toEqual({
      first_name: 'Ada',
      last_name: 'Lovelace',
    });
  });

  it('sends last_name null when an explicit lastName is blank', async () => {
    expect(await captureProfileBody({ firstName: 'Ada', lastName: '' })).toEqual({
      first_name: 'Ada',
      last_name: null,
    });
  });

  it('prefers explicit firstName/lastName over a legacy name string', async () => {
    expect(
      await captureProfileBody({
        firstName: 'Ada',
        lastName: 'Lovelace',
        name: 'Ignored',
      }),
    ).toEqual({ first_name: 'Ada', last_name: 'Lovelace' });
  });

  it('splits a legacy full name into first_name/last_name and maps jobTitle → job_title', async () => {
    expect(await captureProfileBody({ name: 'NIK PATEL', jobTitle: 'CEO' })).toEqual({
      first_name: 'NIK',
      last_name: 'PATEL',
      job_title: 'CEO',
    });
  });

  it('keeps a multi-word surname intact after the first space', async () => {
    expect(await captureProfileBody({ name: 'Nik Vijay Patel' })).toEqual({
      first_name: 'Nik',
      last_name: 'Vijay Patel',
    });
  });

  it('sends last_name null for a single-token name', async () => {
    expect(await captureProfileBody({ name: 'Nik' })).toEqual({
      first_name: 'Nik',
      last_name: null,
    });
  });

  it('omits name fields when only jobTitle is provided', async () => {
    expect(await captureProfileBody({ jobTitle: 'CEO' })).toEqual({ job_title: 'CEO' });
  });
});

describe('authApi.completeOnboarding', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('POSTs to the onboarding-complete route with the bearer token', async () => {
    const fetchMock = vi.fn(async () => Response.json({ data: {} }));
    vi.stubGlobal('fetch', fetchMock);

    await authApi.completeOnboarding('tok_123');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/users/me/onboarding/complete');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok_123');
  });

  it('throws when the backend rejects the completion', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ message: 'nope' }), { status: 500 }),
      ),
    );

    await expect(authApi.completeOnboarding('tok_123')).rejects.toThrow();
  });
});

describe('authApi.deleteAccount', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('DELETEs /users/me with the bearer token', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await authApi.deleteAccount('tok_123');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/users/me');
    expect(init.method).toBe('DELETE');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok_123');
  });

  it('throws when the backend rejects the deletion', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { detail: 'boom' } }), { status: 500 }),
      ),
    );

    await expect(authApi.deleteAccount('tok_123')).rejects.toThrow('boom');
  });
});

describe('authApi — an answer that is not one', () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    await i18n.changeLanguage('en');
  });

  // Bug 47: these reached the red box as the browser's own words.
  it('reports no connection as status 0, like the app’s other requests', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(
      authApi.emailLogin({ email: 'a@b.co', code: 'ABC123' }),
    ).rejects.toMatchObject({ name: 'HttpError', status: 0, method: 'POST' });
  });

  it('gives up on an answer that stops half way', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (_url: string, init: RequestInit) =>
          new Response(
            new ReadableStream({
              start(controller) {
                init.signal?.addEventListener('abort', () =>
                  controller.error(new DOMException('aborted', 'AbortError')),
                );
              },
            }),
            { status: 200 },
          ),
      ),
    );
    const answer = expect(
      authApi.emailVerificationCodeSend('a@b.co'),
    ).rejects.toMatchObject({ status: 0 });
    await vi.advanceTimersByTimeAsync(60_000);
    await answer;
  });

  it('keeps the status of a gateway’s page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>Bad gateway</html>', { status: 502 })),
    );
    await expect(
      authApi.emailLogin({ email: 'a@b.co', code: 'ABC123' }),
    ).rejects.toMatchObject({ name: 'HttpError', status: 502 });
  });

  // A network's own sign-in page answers 200 with HTML.
  it.each([
    ['the email code', () => authApi.emailLogin({ email: 'a@b.co', code: 'ABC123' })],
    ['the second factor', () => authApi.mfaVerify({ code: '123456' }, 'ticket')],
  ])('never shows a success that is not ours (%s)', async (_case, signIn) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response('<html>Welcome to the Wi-Fi</html>', { status: 200 }),
      ),
    );
    const error: unknown = await signIn().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HttpError);
    expect(mapFrontendError(error)).toBe('Something went wrong. Please try again.');
  });

  it.each([
    ['a code sent', () => authApi.emailVerificationCodeSend('a@b.co')],
    ['a saved profile', () => authApi.updateProfile({ name: 'A B' }, 'token')],
    ['a deleted account', () => authApi.deleteAccount('token')],
    ['a finished welcome', () => authApi.completeOnboarding('token')],
  ])('never takes a network’s own page for %s', async (_case, send) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response('<html>Welcome to the Wi-Fi</html>', { status: 200 }),
      ),
    );
    await expect(send()).rejects.toMatchObject({ name: 'HttpError', status: 200 });
  });

  // Bug 49: the server answered in English on a Hindi page, and on a Spanish one.
  it('asks for the app’s language', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: { access_token: 'acc' } }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await i18n.changeLanguage('es');
    await authApi.emailLogin({ email: 'a@b.co', code: 'ABC123' });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).toMatchObject({ 'Accept-Language': 'es' });
  });
});

describe('authApi — a token another tab retired', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    refreshAccessToken.mockReset().mockResolvedValue(undefined);
    getAccessToken.mockReset();
    endRefusedSession.mockReset();
  });

  /** Answers 401 to every token but `live`. */
  function serverKnowing(live: string) {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const sent = (init.headers as Record<string, string>).Authorization;
      return new Response(null, { status: sent === `Bearer ${live}` ? 204 : 401 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  // clinozy-be keeps one live access token per session (bug 48, both tabs at once).
  it('renews it and sends the request again', async () => {
    const fetchMock = serverKnowing('new');
    getAccessToken.mockReturnValue('old');
    refreshAccessToken.mockImplementationOnce(async () => {
      getAccessToken.mockReturnValue('new');
      return undefined;
    });
    await expect(authApi.completeOnboarding('old')).resolves.toBeUndefined();
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses the newer token this tab already has, retiring nothing', async () => {
    const fetchMock = serverKnowing('new');
    getAccessToken.mockReturnValue('new');
    await expect(authApi.completeOnboarding('old')).resolves.toBeUndefined();
    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the session and says there is no connection when the renewal got no answer', async () => {
    serverKnowing('new');
    getAccessToken.mockReturnValue('old');
    refreshAccessToken.mockRejectedValueOnce(new Error('Refresh got no answer'));
    isRefreshUnanswered.mockReturnValueOnce(true);
    await expect(authApi.updateProfile({ name: 'A B' }, 'old')).rejects.toMatchObject({
      status: 0,
      data: { error: { reason: 'REQUEST_NOT_SENT' } },
    });
    expect(endRefusedSession).not.toHaveBeenCalled();
  });

  it('ends the session the server refuses to renew', async () => {
    const fetchMock = serverKnowing('new');
    const refusal = new Error('refused');
    refreshAccessToken.mockRejectedValueOnce(refusal);
    await expect(authApi.updateProfile({ name: 'A B' }, 'old')).rejects.toMatchObject({
      status: 401,
    });
    expect(endRefusedSession).toHaveBeenCalledWith(refusal);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never loops on a token that keeps being retired', async () => {
    const fetchMock = serverKnowing('never');
    let count = 0;
    getAccessToken.mockImplementation(() => {
      count += 1;
      return `token-${count}`;
    });
    await expect(authApi.deleteAccount('old')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
