import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * A glyph that points along the reading direction is mirrored at its call
 * site: the icon barrel does not flip it (see `index.test.tsx`), so every
 * `<ArrowRight>`, `<ChevronLeft>`… in app code carries an `rtl:` class
 * (`rtl:-scale-x-100` or `rtl:rotate-180`). Three arrows shipped without one
 * and kept pointing the English way in Arabic. jsdom applies no
 * `rtl:` variant, so — like `kbd-direction-css.test.ts` — this reads the
 * source.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

const DIRECTIONAL_GLYPHS = [
  'ArrowLeft',
  'ArrowRight',
  'ChevronLeft',
  'ChevronRight',
  'ChevronsLeft',
  'ChevronsRight',
  'PanelLeftOpen',
  'PanelLeftClose',
  'PanelRightOpen',
  'PanelRightClose',
];

/**
 * Call sites that mirror another way. The calendar's arrows get their
 * orientation from react-day-picker, and the vendored calendar root turns them
 * under RTL (`rtl:**:[.rdp-button_previous>svg]:rotate-180`).
 */
const MIRRORED_ELSEWHERE = new Set([
  'src/shared/components/LocalizedCalendar/calendar-parts.tsx',
]);

function appSourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return appSourceFiles(path);
    return path.endsWith('.tsx') && !path.includes('.test.') ? [path] : [];
  });
}

/** The opening tag from `start` to its closing `>`, skipping `>` inside `{…}`. */
function openingTagAt(source: string, start: number): string {
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (character === '{') depth += 1;
    else if (character === '}') depth -= 1;
    else if (character === '>' && depth === 0) return source.slice(start, index + 1);
  }
  return source.slice(start);
}

function unmirroredGlyphs(): string[] {
  const glyph = new RegExp(`<(${DIRECTIONAL_GLYPHS.join('|')})\\b`, 'g');
  return appSourceFiles(join(root, 'src')).flatMap((path) => {
    const file = relative(root, path).split('\\').join('/');
    if (file.startsWith('src/shared/components/ui/') || MIRRORED_ELSEWHERE.has(file))
      return [];
    const source = readFileSync(path, 'utf8');
    return [...source.matchAll(glyph)]
      .filter((match) => !/\brtl:/.test(openingTagAt(source, match.index)))
      .map(
        (match) =>
          `${file}:${source.slice(0, match.index).split('\n').length} <${match[1]}>`,
      );
  });
}

describe('directional icons (RTL)', () => {
  it('mirrors every left/right glyph in app code under RTL', () => {
    expect(unmirroredGlyphs()).toEqual([]);
  });

  it('reads the glyphs it guards (the scan is not empty)', () => {
    const glyph = /<(ArrowRight|ChevronLeft)\b/;
    const sites = appSourceFiles(join(root, 'src')).filter((path) =>
      glyph.test(readFileSync(path, 'utf8')),
    );
    expect(sites.length).toBeGreaterThan(5);
  });
});
