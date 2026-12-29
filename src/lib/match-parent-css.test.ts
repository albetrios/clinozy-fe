import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * A data line with its own direction (`dir="auto"` / `dir="ltr"` with
 * `[text-align:match-parent]`, `src/lib/bidi-isolate.ts`) aligns as its cell
 * does. Chromium drops the standard `match-parent` and knows the `-webkit-`
 * one, so the stylesheet gives the utility both. jsdom runs no text layout, so
 * this reads the source, comments stripped.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const rules = readFileSync(join(root, 'src/index.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

describe('match-parent alignment (RTL)', () => {
  it('names the value Chromium knows for the shared utility', () => {
    expect(rules).toContain(
      String.raw`.\[text-align\:match-parent\] { text-align: -webkit-match-parent; }`,
    );
  });

  it('reads typed text in its own direction, aligned with the page', () => {
    expect(rules).toContain(
      ':where(input, textarea):not([dir]) { unicode-bidi: plaintext; text-align: match-parent; text-align: -webkit-match-parent; }',
    );
  });
});
