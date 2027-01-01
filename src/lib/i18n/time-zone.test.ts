import { describe, expect, it } from 'vitest';

import { isKnownTimeZone, normalizedTimeZone } from './time-zone.ts';

describe('isKnownTimeZone', () => {
  it('knows IANA zones and refuses blanks and made-up names', () => {
    expect(isKnownTimeZone('Asia/Dubai')).toBe(true);
    expect(isKnownTimeZone('')).toBe(false);
    expect(isKnownTimeZone('Nowhere/Atlantis')).toBe(false);
  });
});

describe('normalizedTimeZone', () => {
  it('spells a zone the IANA way, whatever its case', () => {
    expect(normalizedTimeZone('asia/dubai')).toBe('Asia/Dubai');
    expect(normalizedTimeZone('ASIA/HO_CHI_MINH')).toBe('Asia/Ho_Chi_Minh');
  });

  it('keeps a name Intl files under an older alias', () => {
    expect(normalizedTimeZone('asia/kolkata')).toBe('Asia/Kolkata');
  });

  it('is null for a zone the runtime does not know', () => {
    expect(normalizedTimeZone('Nowhere/Atlantis')).toBeNull();
  });
});
