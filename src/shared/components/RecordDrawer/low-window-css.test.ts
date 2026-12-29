import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { LOW_WINDOW_QUERY } from './record-drawer-low-window.ts';

/**
 * The `low` variant, read from the stylesheet (jsdom resolves no media query): which windows
 * it takes is a decision about heights alone, so the heights are pinned here.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const css = readFileSync(join(root, 'src/index.css'), 'utf8');
const query = /@custom-variant low \(@media \(max-height: ([\d.]+)rem\)\);/.exec(css);
const limit = Number(query?.[1]) * 16;

describe('the `low` variant', () => {
  it('is the query the drawer listens to', () => {
    expect(LOW_WINDOW_QUERY).toBe(`(max-height: ${query?.[1]}rem)`);
  });

  it.each([
    ['a phone on its side', 375],
    ['a small Android phone on its side', 360],
    ['a tall phone on its side', 390],
    ['a large phone on its side', 430],
    ['a 1366 × 768 laptop at 200%', 325],
  ])('takes %s (%ipx)', (_window, height) => {
    expect(limit).toBeGreaterThanOrEqual(height);
  });

  it.each([
    ['the smallest upright phone', 568],
    ['an upright phone under its browser bars', 664],
    ['a laptop', 800],
  ])('leaves %s alone (%ipx)', (_window, height) => {
    expect(limit).toBeLessThan(height);
  });
});
