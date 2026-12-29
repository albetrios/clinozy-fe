import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/** The chat's stylesheet and the variant its height repeats; jsdom has no layout to measure. */
const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, 'chat-column.css'), 'utf8');
const app = readFileSync(join(here, '../../../index.css'), 'utf8');

describe('chat-column.css (bug 25)', () => {
  it('asks for the same low window as `low:`', () => {
    const low = /@custom-variant low \(@media (\([^)]+\))\)/.exec(app)?.[1];
    expect(low).toBeDefined();
    expect(css).toContain(`@media ${low} {`);
  });

  it('lets the host scroll the whole column, the thread no trap in it', () => {
    expect(css).toMatch(
      /\[data-slot='chat-column'\] \{[^}]*height: auto;[^}]*overflow: visible/,
    );
    expect(css).toMatch(
      /\[role='log'\] \{[^}]*max-height: 12rem;[^}]*overscroll-behavior: auto/,
    );
    expect(css).toMatch(/patient-file-activity-column'\] \{[^}]*overflow-y: auto/);
  });
});
