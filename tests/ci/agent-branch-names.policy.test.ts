import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { gitEnvironmentWithoutInheritedRepository } from '../../tooling/ci/git-environment.mjs';
import {
  createThrowawayRepository,
  removeThrowawayRepositories,
} from '../../tooling/ci/throwaway-repository.mjs';

// No agent session branch (claude/*, codex/*) is created or pushed: fe-guardrails.mjs (Claude
// PreToolUse) and fe-cursor-shell-guard.mjs (Cursor beforeShellExecution) deny creating, renaming
// to and pushing one (agentBranchReason in _fe-guard-rules.mjs); .husky/pre-push refuses pushing
// from one and the GitHub ruleset .github/rulesets/agent-branch-names.json refuses one on the
// server. Renaming such a branch away is the fix, so it passes, as do switching to and reading it.

const HOOKS = join(process.cwd(), 'agent-os', 'hooks');
const REASON =
  'Agent session branches (claude/*, codex/*) are not created or pushed here — name it <type>/<short-description>, e.g. fix/login-error (rename: git branch -m <type>/<short-description>).';

// The push review gate reads the repository's unpushed diff; a throwaway repository keeps a
// `git push` case from turning into a warning on this checkout's own changes.
const REPOSITORY = createThrowawayRepository({ prefix: 'fe-agent-branch-' }).root;
afterAll(removeThrowawayRepositories);

function claudeGuard(command: string): { decision: string; reason: string } {
  const result = spawnSync(process.execPath, [join(HOOKS, 'fe-guardrails.mjs')], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    cwd: REPOSITORY,
    encoding: 'utf8',
    env: {
      ...gitEnvironmentWithoutInheritedRepository(),
      CLAUDE_PROJECT_DIR: REPOSITORY,
    },
  });
  const stdout = result.stdout.trim();
  if (!stdout) return { decision: 'silent', reason: '' };
  const parsed = JSON.parse(stdout) as {
    hookSpecificOutput?: {
      permissionDecision?: string;
      permissionDecisionReason?: string;
    };
  };
  return {
    decision: parsed.hookSpecificOutput?.permissionDecision ?? 'warn',
    reason: parsed.hookSpecificOutput?.permissionDecisionReason ?? '',
  };
}

function cursorDecision(command: string): string {
  const result = spawnSync(process.execPath, [join(HOOKS, 'fe-cursor-shell-guard.mjs')], {
    input: JSON.stringify({ command }),
    encoding: 'utf8',
  });
  return (JSON.parse(result.stdout) as { permission: string }).permission;
}

const CREATES = [
  'git checkout -b claude/session-request-wx3euu',
  'git checkout -B codex/fix-login origin/main',
  'git switch -c claude/x',
  'git switch -C codex/x',
  'git switch --create claude/x',
  'git switch --force-create=codex/x',
  'git branch claude/x',
  'git branch codex/x origin/main',
  'git branch -m claude/x',
  'git branch -M fix/y codex/y',
  'git branch --move fix/y claude/y',
  'git branch -c fix/y claude/y',
  'git branch --copy codex/y',
  'git worktree add ../tree -b claude/x',
  'git worktree add -B codex/x ../tree origin/main',
  'git -C . checkout -b claude/x',
  'git fetch && git checkout -b codex/x',
];
const PUSHES = [
  'git push origin HEAD:claude/x',
  'git push -u origin fix/y:refs/heads/codex/y',
  'git push origin +HEAD:claude/x',
  'git push origin claude/x',
  'git push -u origin codex/x',
];
const ALLOWED = [
  'git branch -m claude/x fix/y',
  'git branch -m fix/y',
  'git checkout claude/x',
  'git switch claude/x',
  'git branch --list "claude/*"',
  'git branch -D claude/x',
  'git log claude/x',
  'git checkout -b fix/y',
  'git push -u origin fix/y',
  'git push origin --delete claude/x',
  'git commit -m "git checkout -b claude/x"',
];

describe('agent session branches (claude/*, codex/*)', () => {
  it.each([...CREATES, ...PUSHES])('fe-guardrails.mjs denies %s', (command) => {
    expect(claudeGuard(command)).toEqual({
      decision: 'deny',
      reason: `Blocked by clinozy-fe guardrail: ${REASON}`,
    });
  });

  it.each([...CREATES, ...PUSHES])('fe-cursor-shell-guard.mjs denies %s', (command) => {
    expect(cursorDecision(command)).toBe('deny');
  });

  it.each(ALLOWED)('both guards let %s through', (command) => {
    expect(claudeGuard(command).decision).toBe('silent');
    expect(cursorDecision(command)).toBe('allow');
  });
});
