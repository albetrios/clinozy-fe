import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const workflow = (name: string): string =>
  readFileSync(join(process.cwd(), '.github/workflows', name), 'utf8');

/** The step whose `- name:` line is `name`, up to the next step. */
function step(text: string, name: string): string {
  const start = text.indexOf(`- name: ${name}\n`);
  expect(start, name).toBeGreaterThan(-1);
  // The next step, or the comment block above it.
  const next = text.slice(start + 1).search(/\n {6}(?:- |#)/);
  return text.slice(start, next === -1 ? undefined : start + 1 + next);
}

// GitHub accepts code scanning results for a private repository only with Code Security; without
// it every upload fails its job. CODE_SCANNING=disabled skips the uploads — but the scans still
// gate: CodeQL fails on any result, and Trivy's table scan still blocks.
describe('the code scanning switch', () => {
  it('CodeQL keeps its results from the upload and fails on any of them when disabled', () => {
    const text = workflow('codeql.yml');
    const analyze = step(text, 'Perform CodeQL Analysis');
    expect(analyze).toContain(
      "upload: ${{ vars.CODE_SCANNING == 'disabled' && 'never' || 'always' }}",
    );
    expect(analyze).toContain('output: codeql-results');
    const gate = step(text, 'Fail on CodeQL results (code scanning disabled)');
    expect(gate).toContain("if: vars.CODE_SCANNING == 'disabled'");
    expect(gate).toContain('codeql-results/*.sarif');
    expect(gate).toContain('exit 1');
    expect(gate).toContain('title=Code scanning upload skipped');
  });

  it('Trivy skips only its SARIF when disabled; the table scan still blocks', () => {
    const text = workflow('pr-ci.yml');
    const table = step(text, 'Scan IaC for misconfigurations (table — blocking)');
    expect(table).not.toContain('CODE_SCANNING');
    expect(table).toContain('exit-code: 1');
    for (const name of [
      'Scan IaC for misconfigurations (SARIF — non-blocking, for Security tab)',
      'Upload IaC Trivy SARIF',
    ]) {
      expect(step(text, name), name).toContain("vars.CODE_SCANNING != 'disabled'");
    }
    expect(step(text, 'Code scanning disabled')).toContain(
      'title=Code scanning upload skipped',
    );
  });
});
