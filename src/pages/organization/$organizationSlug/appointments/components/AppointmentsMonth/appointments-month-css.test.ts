import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/** The stylesheet with its line breaks folded; jsdom has no layout to measure. */
const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'appointments-month.css'),
  'utf8',
).replace(/\s+/g, ' ');
/** What follows a media query up to the next one. */
const under = (media: string) =>
  css.split(`@media ${media} {`)[1]?.split('@media')[0] ?? '';

describe('appointments-month.css', () => {
  it('24-b: ends the month above a notice and the tab bar on a phone, and the cookie card below sm', () => {
    const phone = under('(max-width: 47.9375rem)');
    expect(phone).toContain('margin-bottom: var(--floating-notice-height)');
    expect(phone).toMatch(/--month-end: calc\([^;]*--floating-bottom-offset/);
    expect(phone).toContain('grid-auto-rows: minmax(2.125rem, 1fr)');
    expect(under('(max-width: 39.9375rem)')).toContain('--consent-card-height');
  });

  it('gives a low window readable rows, scrolled in the card from md', () => {
    expect(under('(max-height: 30rem)')).toContain('grid-auto-rows: minmax(4rem, 1fr)');
    expect(under('(max-height: 30rem) and (min-width: 48rem)')).toContain(
      'overflow-y: auto',
    );
  });

  it('24-a: takes a tap on "+<n>" at 24px, drawn 20px or 16px high', () => {
    expect(css).toMatch(/\[data-month-more\]::after \{[^}]*inset: -3px 0/);
    expect(css).toMatch(
      /\[data-month-more='tight'\]::after \{[^}]*inset-block: -8px -1px/,
    );
  });
});
