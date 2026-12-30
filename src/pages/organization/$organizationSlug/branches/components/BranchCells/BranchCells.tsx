import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils.ts';
import type { AppBranch } from '@/shared/api/app/branches-contracts.ts';
import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import { AvatarStack, TonePill } from '@/shared/components/Cells/index.ts';

import { BRANCHES_KEYS, BRANCHES_NS } from '../../branches.constants.ts';

/** The Branch cell: the chip in the branch's tone, and grey "Main" on the main branch. */
export function BranchNameCell({ branch }: { branch: AppBranch }) {
  const { t } = useTranslation(BRANCHES_NS);
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      <TonePill tone={branch.tone}>{branch.name}</TonePill>
      {branch.isMain ? (
        <TonePill tone="neutral">{t(BRANCHES_KEYS.mainPill)}</TonePill>
      ) : null}
    </span>
  );
}

/**
 * A two-line cell (Address, Contact, Default people): the value 13px over its
 * 11.5px grey sub-line, each truncated; `quiet` greys the value ("Not set").
 * Each line takes its own direction from its text (`dir="auto"`, as the shared
 * `TextCell`): "+91 74900 20099" and "5 Lake Road" stay whole on a
 * right-to-left page, aligned as the cell is.
 */
export function BranchLinesCell({
  value,
  sub,
  quiet = false,
}: {
  value: string;
  sub?: string;
  quiet?: boolean;
}) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5 leading-[1.3]">
      <span
        dir="auto"
        className={cn(
          'text-body truncate [text-align:match-parent] tabular-nums',
          quiet ? 'text-muted-foreground' : 'text-foreground',
        )}
      >
        {value}
      </span>
      {sub ? (
        <span
          dir="auto"
          className="text-caption text-muted-foreground truncate [text-align:match-parent]"
        >
          {sub}
        </span>
      ) : null}
    </span>
  );
}

/** The Opening hours cell: "Mon–Sat · 10:00–20:00". */
export function BranchHoursCell({ value }: { value: string }) {
  return (
    <span className="text-foreground-soft block min-w-0 truncate tabular-nums">
      {value || '—'}
    </span>
  );
}

/**
 * The Team cell: up to four active people as 28px avatar pills, the first
 * with its short name ("Riya S."), then "+5" (H:5198). The pills stop at the
 * cell's edge — the prototype lets them run under Default people (§7.3).
 */
export function BranchTeamCell({ team }: { team: readonly TeamMember[] }) {
  if (team.length === 0) return null;
  return (
    <span className="flex min-w-0 overflow-hidden">
      <AvatarStack
        max={4}
        nameFirst
        people={team.map((member) => ({
          id: member.membershipId,
          name: member.name,
          initials: member.initials,
          avatarUrl: member.avatarUrl,
          tone: member.tone,
        }))}
      />
    </span>
  );
}

/** The Status cell: "Open" sage with its dot, "Closed" grey with its dot. */
export function BranchStatusCell({ active }: { active: boolean }) {
  const { t } = useTranslation(BRANCHES_NS);
  return active ? (
    <TonePill tone="sage" dot>
      {t(BRANCHES_KEYS.status.open)}
    </TonePill>
  ) : (
    <TonePill tone="neutral" dot>
      {t(BRANCHES_KEYS.status.closed)}
    </TonePill>
  );
}
