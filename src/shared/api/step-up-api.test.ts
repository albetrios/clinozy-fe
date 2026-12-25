import { describe, expect, it, vi } from 'vitest';

import { HttpError } from '@/shared/errors/HttpError.ts';

const { getMock, postMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn(),
}));
vi.mock('@/core/http/fetch-client.ts', () => ({
  apiClient: { get: getMock, post: postMock },
}));

import {
  isStepUpRequiredError,
  listAuthMethods,
  stepUpWithEmailCode,
  stepUpWithPassword,
  stepUpWithTotp,
} from './step-up-api.ts';

describe('step-up-api', () => {
  it('lists auth methods as {id, methodType}', async () => {
    getMock.mockResolvedValue({
      data: [
        { id: 'am_1', method_type: 'PASSWORD', provider: null },
        { id: 'am_2', method_type: 'OAUTH', provider: 'google' },
      ],
    });
    await expect(listAuthMethods()).resolves.toEqual([
      { id: 'am_1', methodType: 'PASSWORD' },
      { id: 'am_2', methodType: 'OAUTH' },
    ]);
    expect(getMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/me/auth-methods'),
    );
  });

  it('steps up with a password via POST /auth/step-up', async () => {
    postMock.mockResolvedValue({ data: null });
    await stepUpWithPassword('hunter2');
    expect(postMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/step-up'),
      {
        password: 'hunter2',
      },
      { skip401: true },
    );
  });

  it('steps up with a bootstrap email code via POST /auth/step-up', async () => {
    postMock.mockResolvedValue({ data: null });
    await stepUpWithEmailCode('A1B2C3');
    expect(postMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/step-up'),
      {
        code: 'A1B2C3',
      },
      { skip401: true },
    );
  });

  it('steps up with TOTP via POST /auth/me/mfa/verify', async () => {
    postMock.mockResolvedValue({ data: null });
    await stepUpWithTotp('123456');
    expect(postMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/me/mfa/verify'),
      {
        code: '123456',
      },
      { skip401: true },
    );
  });
});

/** A 403 the way clinozy-be words it, with or without its machine reason. */
const refusal = (error: { reason?: string; detail?: string }, status = 403) =>
  new HttpError('Forbidden', status, '/x', 'POST', { error });

describe('isStepUpRequiredError', () => {
  it.each([
    'recent_step_up_required',
    'strong_step_up_required',
    'second_factor_not_settled',
  ])('goes by the reason %s, whatever the words are', (reason) => {
    expect(isStepUpRequiredError(refusal({ reason, detail: '本人確認が必要です' }))).toBe(
      true,
    );
  });

  // Copied from clinozy-be `locales/{en,es}/errors.json`: a server that sends no reason
  // yet is still understood in both languages it answers in.
  it.each([
    ['en, recent', 'Recent step-up authentication is required for this action'],
    [
      'en, strong',
      'This action requires a recent step-up with your password or MFA; an email-code step-up is not sufficient.',
    ],
    [
      'es, recent',
      'Se requiere una autenticación de confirmación reciente para esta acción',
    ],
    [
      'es, strong',
      'Esta acción requiere una confirmación reciente con tu contraseña o MFA; una confirmación por código de correo no es suficiente.',
    ],
  ])('falls back to the wording (%s)', (_case, detail) => {
    expect(isStepUpRequiredError(refusal({ detail }))).toBe(true);
  });

  it('rejects other 403s, other statuses, and non-HTTP errors', () => {
    expect(isStepUpRequiredError(refusal({ detail: 'You cannot do that' }))).toBe(false);
    expect(
      isStepUpRequiredError(
        refusal({ reason: 'mfa_required', detail: 'Two-factor is required here' }),
      ),
    ).toBe(false);
    expect(
      isStepUpRequiredError(refusal({ reason: 'recent_step_up_required' }, 401)),
    ).toBe(false);
    expect(isStepUpRequiredError(new Error('boom'))).toBe(false);
  });
});
