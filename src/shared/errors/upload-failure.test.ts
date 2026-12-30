import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import i18n from '@/lib/i18n/i18n.ts';
import { ensureNamespace } from '@/lib/i18n/load-namespace.ts';
import spanishErrors from '@/locales/es/errors.json';
import hindiErrors from '@/locales/hi/errors.json';

import { AppError } from './AppError.ts';
import { FRONTEND_ERROR_CODES as CODES } from './frontend-error-codes.ts';
import { HttpError } from './HttpError.ts';
import { uploadFailureMessage, uploadFailureOf } from './upload-failure.ts';

const refusal = (status: number, error: object = {}) =>
  new HttpError('x', status, '/x', 'POST', { error });
const ours = (code: string, status = 400) => new AppError(code, status, code);

beforeAll(async () => {
  await ensureNamespace('hi', 'errors');
  await ensureNamespace('es', 'errors');
});

afterEach(async () => {
  await i18n.changeLanguage('en');
});

describe('uploadFailureOf', () => {
  it.each([
    ['no connection', refusal(0)],
    ['a request that never left', refusal(0, { reason: CODES.REQUEST_NOT_SENT })],
    ['a timeout', refusal(408)],
    ['too many requests', refusal(429)],
    ['a server error', refusal(500)],
    ['a busy server', refusal(503)],
    ['a session renewed since', refusal(401)],
    ['a first send still running', refusal(409, { code: 'conflict_in_flight' })],
    ['a record changed at the same time', refusal(409, { reason: 'record_changed' })],
    ['a preview that can be left', refusal(403, { reason: CODES.VIEW_AS_READ_ONLY })],
    ['storage out of reach', ours(CODES.UPLOAD_STORAGE_UNREACHABLE, 0)],
    ['an expired upload link', ours(CODES.UPLOAD_STORAGE_REJECTED, 403)],
    ['a confirm that did not go through', ours(CODES.UPLOAD_NOT_CONFIRMED, 502)],
    ['too many uploads waiting', ours(CODES.UPLOAD_TOO_MANY_WAITING)],
    ['an error nobody named', new Error('boom')],
  ])('offers another try after %s', (_name, error) => {
    expect(uploadFailureOf(error).canRetry).toBe(true);
  });

  it.each([
    ['a bad name', ours(CODES.UPLOAD_INVALID_FILE_NAME)],
    ['a wrong ending', ours(CODES.UPLOAD_NAME_ENDING)],
    ['a kind not taken', ours(CODES.UPLOAD_TYPE_NOT_ALLOWED)],
    ['a file too large', ours(CODES.UPLOAD_TOO_LARGE)],
    ['an empty file', ours(CODES.UPLOAD_EMPTY)],
    ['a wrong content', ours(CODES.UPLOAD_CONTENT_MISMATCH)],
    ['another clinic', ours(CODES.WORKSPACE_SWITCHED, 409)],
    ['a clinic switched', refusal(401, { reason: CODES.WORKSPACE_SWITCHED })],
    ['a 400', refusal(400)],
    ['a missing right', refusal(403)],
    ['a record that is gone', refusal(404)],
    ['a conflict', refusal(409)],
    ['a photo filed already', refusal(409, { reason: 'image_exists' })],
    ['a 413', refusal(413)],
    ['a 415', refusal(415)],
    ['a 422', refusal(422)],
  ])('offers none after %s', (_name, error) => {
    expect(uploadFailureOf(error).canRetry).toBe(false);
  });
});

describe('uploadFailureMessage', () => {
  it('says the server’s words for the field it refused, in a language it speaks', () => {
    const failure = uploadFailureOf(
      refusal(400, {
        detail: 'Invalid input',
        errors: [{ field: 'file_key', message: 'A photo is a JPG or PNG' }],
      }),
    );
    expect(uploadFailureMessage(failure)).toBe('A photo is a JPG or PNG');
    expect(
      uploadFailureMessage(
        uploadFailureOf(refusal(404, { detail: 'Patient not found' })),
      ),
    ).toBe('Patient not found');
  });

  it('says a dropped connection and a library’s words in ours', () => {
    expect(uploadFailureMessage(uploadFailureOf(refusal(0)))).toMatch(/^Can’t reach /);
    expect(uploadFailureMessage(uploadFailureOf(new Error('boom')))).toBe(
      'Something went wrong. Please try again.',
    );
  });

  it('says a record changed at the same time as something to try again, never to reload', async () => {
    const changed = uploadFailureOf(refusal(409, { reason: 'record_changed' }));
    expect(uploadFailureMessage(changed)).toBe(
      'Somebody changed this record at the same time. Try again.',
    );
    await i18n.changeLanguage('hi');
    expect(uploadFailureMessage(changed)).toBe(hindiErrors.frontend.upload.recordChanged);
  });

  it('never leaks a server’s insides', () => {
    const leak = refusal(500, { detail: 'select * from uploads' });
    expect(uploadFailureMessage(uploadFailureOf(leak))).not.toContain('select');
  });

  it('follows the app language, never English inside Hindi', async () => {
    await i18n.changeLanguage('hi');
    const gone = uploadFailureOf(refusal(404, { detail: 'Patient not found' }));
    expect(uploadFailureMessage(gone)).toBe(hindiErrors.api.http404);
    expect(
      uploadFailureMessage(uploadFailureOf(ours(CODES.UPLOAD_CONTENT_MISMATCH))),
    ).toBe(hindiErrors.frontend.upload.contentMismatch);
  });

  it('drops the server’s words once the language changed after the failure', async () => {
    const gone = uploadFailureOf(refusal(404, { detail: 'Patient not found' }));
    await i18n.changeLanguage('es');
    expect(uploadFailureMessage(gone)).toBe(spanishErrors.api.http404);
  });
});
