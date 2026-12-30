import type { Tone } from '@/shared/api/app/app-schema.ts';
import type { TeamMember } from '@/shared/api/app/users-contracts.ts';
import { isInvitationExpired } from '@/shared/api/organization-contracts.ts';

import { USERS_KEYS } from '../../users.constants.ts';

/** A role or branch pill as the Team draws it: its label in its tone. */
export interface TeamPill {
  id: string;
  label: string;
  tone: Tone;
}

/** A member's status as the Team list words it; an invitation past its date reads `expired`. */
export type TeamStatus = 'active' | 'inactive' | 'invited' | 'expired';

/** Each status' words and pill tone — the Team list's Status cell and the user drawer's badge. */
export const TEAM_STATUS_PILLS = {
  active: { labelKey: USERS_KEYS.status.active, tone: 'sage' },
  inactive: { labelKey: USERS_KEYS.status.inactive, tone: null },
  invited: { labelKey: USERS_KEYS.status.invited, tone: 'butter' },
  expired: { labelKey: USERS_KEYS.status.expired, tone: 'butter' },
} as const satisfies Record<TeamStatus, { labelKey: string; tone: Tone | null }>;

/** Where a member stands: joined and active or not, or invited — the invitation live or expired. */
export function teamStatusOf(
  member: Pick<TeamMember, 'status' | 'invitation'>,
): TeamStatus {
  if (member.status !== 'invited') {
    return member.status === 'active' ? 'active' : 'inactive';
  }
  return member.invitation && isInvitationExpired(member.invitation)
    ? 'expired'
    : 'invited';
}
