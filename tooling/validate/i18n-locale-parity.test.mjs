import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const GATE = join(ROOT, 'tooling/validate/i18n-locale-parity.mjs');

const LOCALE_CONFIG = `export const I18N_LOCALES = ['en', 'es'] as const;
export type I18nLocale = (typeof I18N_LOCALES)[number];
export const DEFAULT_LOCALE: I18nLocale = 'en';
export const PARTIAL_UI_LOCALES: ReadonlySet<I18nLocale> = new Set([]);
`;

/**
 * Run the gate against a throwaway tree with an English and a Spanish `sample`
 * bundle. A gate never watched failing is a green checkmark, not a gate
 * (agent-os/skills/fe-guard-authoring): the failing bundles cannot live in the
 * real `src/locales`, so the gate takes `I18N_PARITY_ROOT`.
 */
function runGateOn({ english, spanish }) {
  const root = mkdtempSync(join(tmpdir(), 'i18n-parity-'));
  try {
    const config = join(root, 'src/lib/i18n/locales.ts');
    mkdirSync(dirname(config), { recursive: true });
    writeFileSync(config, LOCALE_CONFIG);
    for (const [locale, bundle] of [
      ['en', english],
      ['es', spanish],
    ]) {
      mkdirSync(join(root, 'src/locales', locale), { recursive: true });
      writeFileSync(
        join(root, 'src/locales', locale, 'sample.json'),
        JSON.stringify(bundle),
      );
    }
    const result = spawnSync('node', [GATE], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, I18N_PARITY_ROOT: root },
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const PAIRS = { intro: { reasons: [['Bold.', 'Rest.']] } };

describe('validate:i18n-parity', () => {
  it('passes on the current tree', () => {
    const result = spawnSync('node', [GATE], { cwd: ROOT, encoding: 'utf8' });
    expect(result.status, `${result.stdout}${result.stderr}`).toBe(0);
    expect(result.stdout).toMatch(/i18n locale parity OK/);
  });

  it('passes a locale whose list items have English’s shape', () => {
    const result = runGateOn({
      english: PAIRS,
      spanish: { intro: { reasons: [['Negrita.', 'Resto.']] } },
    });
    expect(result.status, result.output).toBe(0);
  });

  it('fails a list of plain strings where English holds pairs', () => {
    const result = runGateOn({
      english: PAIRS,
      spanish: { intro: { reasons: ['An old plain reason'] } },
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain(
      'es/sample.json has 1 list(s) shaped unlike en (intro.reasons: [[string,string]] expected, got [string])',
    );
  });

  it('fails a list with a different number of items', () => {
    const result = runGateOn({
      english: {
        intro: {
          reasons: [
            ['One.', 'Rest.'],
            ['Two.', 'Rest.'],
          ],
        },
      },
      spanish: PAIRS,
    });
    expect(result.status).toBe(1);
    expect(result.output).toContain('intro.reasons');
  });
});
