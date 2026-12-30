import { expect, it } from 'vitest';

import { figureParts } from './figure-parts.ts';

it('reads a locale’s own marks, in 0–9 digits', () => {
  const marksOf = (tag: string) =>
    figureParts(tag)
      .filter(({ type }) => type === 'decimal')
      .map(({ value }) => value);
  expect(marksOf('de-DE')).toEqual([',', ',']);
  expect(marksOf('en-IN')).toEqual(['.', '.']);
  expect(figureParts('ar-EG').some(({ value }) => /[٠-٩]/.test(value))).toBe(false);
  expect(() => figureParts('not a tag')).toThrow(RangeError);
});
