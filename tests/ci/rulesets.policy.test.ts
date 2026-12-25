import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// Locks the single-trunk model: exactly ONE committed ruleset protects a branch,
// targeting `main` only, beside the one that refuses agent session branches
// (claude/**, codex/**). A third ruleset file or a non-main protected target fails
// here — this is the committed side of "one trunk, one ruleset"; the remote side is
// enforced by `pnpm github:sync --prune`, which deletes any remote branch ruleset not
// in this directory.
const RULESETS_DIR = join(process.cwd(), '.github/rulesets');

/** @returns {{ fileName: string, payload: any }[]} */
function loadRulesets() {
  return readdirSync(RULESETS_DIR)
    .filter((fileName) => fileName.endsWith('.json'))
    .sort()
    .map((fileName) => ({
      fileName,
      payload: JSON.parse(readFileSync(join(RULESETS_DIR, fileName), 'utf8')),
    }));
}

describe('branch rulesets policy (one trunk, one ruleset)', () => {
  const allRulesets = loadRulesets();
  // The trunk ruleset; the agent session branch ruleset is pinned in its own block below.
  const rulesets = allRulesets.filter((ruleset) => ruleset.fileName === 'main.json');

  it('commits exactly two ruleset files — agent-branch-names.json and main.json', () => {
    expect(allRulesets.map((ruleset) => ruleset.fileName)).toEqual([
      'agent-branch-names.json',
      'main.json',
    ]);
  });

  it('is a branch ruleset that targets main only (no dev or other branch)', () => {
    for (const { fileName, payload } of rulesets) {
      expect(payload.target, `${fileName}: target`).toBe('branch');
      expect(
        payload?.conditions?.ref_name?.include,
        `${fileName}: ref_name.include`,
      ).toEqual(['refs/heads/main']);
      expect(
        payload?.conditions?.ref_name?.exclude ?? [],
        `${fileName}: ref_name.exclude`,
      ).toEqual([]);
    }
  });

  it('is named "Protect main" (the name the drift guard and sync match on)', () => {
    expect(rulesets[0]?.payload?.name).toBe('Protect main');
  });

  it('pins the governance rules the trunk depends on (squash-only, linear history, checks)', () => {
    // The weekly canary checks ruleset PRESENCE only (the Actions token cannot
    // read secrets to diff parameters), so the committed JSON is the one place
    // rule CONTENT is pinned — a dropped rule here would otherwise vanish
    // silently on the next `pnpm github:sync --prune`.
    // NOTE: `required_signatures` is intentionally NOT pinned — branch commits are
    // unsigned and the GitHub squash-merge commit that lands on main is signed anyway,
    // so the rule only ever deadlocked merges once `bypass_actors` was removed.
    const ruleTypes = (
      (rulesets[0]?.payload?.rules ?? []) as Array<{ type: string }>
    ).map((rule) => rule.type);
    expect(ruleTypes).toEqual(
      expect.arrayContaining([
        'required_linear_history',
        'pull_request',
        'required_status_checks',
        'deletion',
        'non_fast_forward',
      ]),
    );
    // required_signatures must NOT come back (it would deadlock every unsigned-commit PR).
    expect(ruleTypes).not.toContain('required_signatures');
    const pullRequestRule = (
      (rulesets[0]?.payload?.rules ?? []) as Array<{
        type: string;
        parameters?: { allowed_merge_methods?: string[] };
      }>
    ).find((rule) => rule.type === 'pull_request');
    expect(pullRequestRule?.parameters?.allowed_merge_methods).toEqual(['squash']);
  });

  it('has NO bypass actors — a red/pending required check cannot be merged by anyone', () => {
    // The bug this locks out: a repo-admin `pull_request` bypass let a red `Quality gate`
    // merge through the merge API. With zero bypass actors, a failing/pending required
    // check blocks the merge for everyone — the repo owner included. Never re-add these.
    expect(rulesets[0]?.payload?.bypass_actors ?? []).toEqual([]);
  });

  it('does not require branches to be up to date (strict off) so a green PR merges cleanly', () => {
    // A branch behind main is still tested with main's commits: every PR lane tests the PR
    // merged with main (pr-merge-commit.policy.test.ts).
    const checksRule = (
      (rulesets[0]?.payload?.rules ?? []) as Array<{
        type: string;
        parameters?: { strict_required_status_checks_policy?: boolean };
      }>
    ).find((rule) => rule.type === 'required_status_checks');
    expect(checksRule?.parameters?.strict_required_status_checks_policy).toBe(false);
  });
});

describe('agent session branch ruleset', () => {
  const ruleset = loadRulesets().find(
    (entry) => entry.fileName === 'agent-branch-names.json',
  )?.payload;

  it('refuses creating claude/** and codex/** on GitHub, for everyone', () => {
    // The server side of the rule .husky/pre-push and the guard hook enforce locally: an agent
    // session branch (claude/*, codex/*) is renamed to <type>/<short-description> before its
    // first push. No bypass actor, so SKIP_BRANCH_CHECK=1 cannot land one either.
    expect(ruleset).toEqual({
      name: 'No agent session branches',
      target: 'branch',
      enforcement: 'active',
      bypass_actors: [],
      conditions: {
        ref_name: {
          include: ['refs/heads/claude/**', 'refs/heads/codex/**'],
          exclude: [],
        },
      },
      rules: [{ type: 'creation' }],
    });
  });
});
