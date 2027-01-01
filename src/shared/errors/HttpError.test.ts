import { describe, expect, it } from 'vitest';

import {
  apiErrorDetails,
  apiErrorReason,
  HttpError,
  isClientRefusal,
  isHttpError,
  isNotFound,
  isRecordChanged,
  isUnauthorized,
} from './HttpError.ts';

describe('HttpError', () => {
  it('creates error with status, url, method, data', () => {
    const err = new HttpError('Bad request', 400, '/api/test', 'POST', {
      message: 'Validation failed',
    });
    expect(err.message).toBe('Bad request');
    expect(err.status).toBe(400);
    expect(err.url).toBe('/api/test');
    expect(err.method).toBe('POST');
    expect(err.data).toEqual({ message: 'Validation failed' });
    expect(err.name).toBe('HttpError');
  });

  it('isHttpError returns true for HttpError', () => {
    expect(isHttpError(new HttpError('x', 500, '/', 'GET'))).toBe(true);
  });

  it('isHttpError returns false for other values', () => {
    expect(isHttpError(new Error('x'))).toBe(false);
    expect(isHttpError(null)).toBe(false);
    expect(isHttpError('string')).toBe(false);
  });

  it('isUnauthorized returns true for 401 HttpError', () => {
    expect(isUnauthorized(new HttpError('Unauthorized', 401, '/', 'GET'))).toBe(true);
  });

  it('isUnauthorized returns false for non-401', () => {
    expect(isUnauthorized(new HttpError('Forbidden', 403, '/', 'GET'))).toBe(false);
    expect(isUnauthorized(new Error('x'))).toBe(false);
  });

  it('isClientRefusal is a 4xx answer — never a dropped connection (status 0) or a 5xx', () => {
    for (const status of [400, 403, 404, 409, 422, 429]) {
      expect(isClientRefusal(new HttpError('refused', status, '/', 'POST'))).toBe(true);
    }
    for (const status of [0, 500, 503]) {
      expect(isClientRefusal(new HttpError('failed', status, '/', 'POST'))).toBe(false);
    }
    expect(isClientRefusal(new TypeError('Failed to fetch'))).toBe(false);
  });

  it('isNotFound is true only for a 404 HttpError', () => {
    expect(isNotFound(new HttpError('Not found', 404, '/', 'GET'))).toBe(true);
    expect(isNotFound(new HttpError('Server error', 500, '/', 'GET'))).toBe(false);
    expect(isNotFound(new TypeError('Failed to fetch'))).toBe(false);
    expect(isNotFound(null)).toBe(false);
  });
});

describe('HttpError — the response body stays out of telemetry (SEC-01)', () => {
  it('reads its body as `data`, but never lists it among its own fields', () => {
    const error = new HttpError('Internal error', 503, '/api/v1/app/contacts', 'GET', {
      error: { detail: 'No contact matches Priya' },
    });

    expect(error.data).toEqual({ error: { detail: 'No contact matches Priya' } });
    expect(Object.keys(error)).not.toContain('data');
    expect(JSON.stringify({ ...error })).not.toContain('Priya');
  });
});

describe('apiErrorReason', () => {
  it('reads the refusal reason from the body', () => {
    const error = new HttpError('x', 401, '/u', 'POST', {
      error: { code: 'UNAUTHORIZED', reason: 'code_expired' },
    });
    expect(apiErrorReason(error)).toBe('code_expired');
  });

  it('is undefined without a reason or for a non-HTTP error', () => {
    expect(apiErrorReason(new HttpError('x', 500, '/u', 'GET', {}))).toBeUndefined();
    expect(apiErrorReason(new Error('x'))).toBeUndefined();
  });
});

describe('isRecordChanged', () => {
  const refused = (status: number, reason: string) =>
    new HttpError('Conflict', status, '/app/x', 'PATCH', { error: { reason } });

  it('spots a record_changed conflict, and only that reason', () => {
    expect(isRecordChanged(refused(409, 'record_changed'))).toBe(true);
    expect(isRecordChanged(refused(409, 'name_taken'))).toBe(false);
    expect(isRecordChanged(refused(400, 'record_changed'))).toBe(false);
    expect(isRecordChanged(new Error('x'))).toBe(false);
  });
});

describe('apiErrorDetails', () => {
  it('reads the refusal’s details, keeping only text and numbers', () => {
    const error = new HttpError('Conflict', 409, '/app/leads', 'POST', {
      error: {
        reason: 'lead_held',
        details: {
          lead_id: 'lead_a',
          owner_name: 'Nidhi',
          held_until: null,
          lead_number: 48,
          nested: { a: 1 },
          blank: '',
        },
      },
    });
    expect(apiErrorDetails(error)).toEqual({
      lead_id: 'lead_a',
      owner_name: 'Nidhi',
      lead_number: 48,
    });
  });

  it('is empty without details (an older server) or for a non-HTTP error', () => {
    expect(
      apiErrorDetails(new HttpError('x', 409, '/u', 'POST', { error: { reason: 'r' } })),
    ).toEqual({});
    expect(
      apiErrorDetails(new HttpError('x', 409, '/u', 'POST', { error: { details: [1] } })),
    ).toEqual({});
    expect(apiErrorDetails(new Error('x'))).toEqual({});
  });
});
