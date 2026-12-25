import { describe, expect, it } from 'vitest';

import { isApiKeyExpired } from './api-key-expiry.ts';

const AT = '2026-06-01T00:00:00.000Z';

describe('isApiKeyExpired', () => {
  it.each([
    ['a key with no expiry', undefined, false, 0],
    ['the moment before', AT, false, -1],
    ['the moment itself', AT, true, 0],
    ['any time after', AT, true, 1],
  ])('%s', (_case, expiresAt, expired, offset) => {
    expect(isApiKeyExpired({ expiresAt }, Date.parse(AT) + offset)).toBe(expired);
  });
});
