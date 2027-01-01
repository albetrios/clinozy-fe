import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * A focused table row keeps its ring inside the row under every Focus axis
 * (bug 122): the axis rules in `index.css` are `!important` box-shadows jsdom
 * cannot apply, hence a read of the source, as `feedback-trigger-css.test.ts` does.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
/** The stylesheet without comments, every run of white space one space (Prettier wraps selectors). */
const rules = readFileSync(join(root, 'src/index.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

/** The declarations of the one rule for `selector`. */
function ruleFor(selector: string): string {
  const start = rules.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  return rules.slice(start, rules.indexOf('}', start));
}

describe('a table or task row’s focus ring under the Focus axis', () => {
  it.each(['glow', 'offset'])('draws %s inside the row, never outset', (axis) => {
    const rule = ruleFor(
      `[data-focus='${axis}'] :is([data-slot='data-table-row'], [data-slot='task-row']):focus-visible`,
    );
    const shadows = topLevelParts(rule.slice(rule.indexOf('box-shadow:')));
    expect(shadows.length).toBeGreaterThan(0);
    for (const shadow of shadows) expect(shadow).toMatch(/inset/);
  });

  it('draws glow strong enough to read (3:1) — never the faint 40% of the general rule', () => {
    const rule = ruleFor(
      "[data-focus='glow'] :is([data-slot='data-table-row'], [data-slot='task-row']):focus-visible",
    );
    const strength = Number(/var\(--color-ring\) (\d+)%/.exec(rule)?.[1]);
    expect(strength).toBeGreaterThanOrEqual(75);
  });

  it('comes after the axis’s general rule, so it wins at the same importance', () => {
    for (const axis of ['glow', 'offset']) {
      expect(
        rules.indexOf(
          `[data-focus='${axis}'] :is([data-slot='data-table-row'], [data-slot='task-row']):focus-visible`,
        ),
      ).toBeGreaterThan(
        rules.indexOf(`[data-focus='${axis}'] [data-slot]:focus-visible {`),
      );
    }
  });
});

/** `value` split at its top-level commas (a comma inside parentheses stays). */
function topLevelParts(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const character of value) {
    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;
    if (character === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += character;
  }
  return [...parts, current];
}
