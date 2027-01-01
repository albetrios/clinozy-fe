import { doctorCapability } from '@/shared/api/app/doctor-roles.ts';
import { useAppRoles } from '@/shared/hooks/useAppRoles/index.ts';
import { useMyMembershipId } from '@/shared/hooks/useMyMembership/index.ts';
import { useTeamDirectory } from '@/shared/hooks/useTeamDirectory/index.ts';

/** Who a new record starts with, and whether the team has answered. */
export interface DefaultStaff {
  id: string | null;
  ready: boolean;
}

/**
 * Who a new record's Doctor or Therapist starts as (KICKOFF §6.6; the prototype's `ptDoc()` /
 * `ptTher()`): the one on the patient's last record of the kind while they are on the team. Else,
 * for a doctor, the signed-in member when they hold a doctor's role, else the first member of the
 * team who does (`doctorCapability` — Doctor or Owner), else nobody: never simply the first of the
 * team, who may be the accountant (bugs 156, 199). A therapist starts as the signed-in member on
 * the team (the roles name no therapist apart, M41), else stays empty. Ready once the team, the
 * roles and the member's own membership have answered.
 */
export function useDefaultStaff(
  staffRole: 'doctor' | 'therapist',
  lastId: string | null | undefined,
): DefaultStaff {
  const team = useTeamDirectory();
  const roles = useAppRoles();
  const me = useMyMembershipId();
  const ready = !team.isPending && !roles.isPending && me !== undefined;
  if (lastId && team.byId.has(lastId)) return { id: lastId, ready };
  if (staffRole === 'therapist') {
    return { id: me && team.byId.has(me) ? me : null, ready };
  }
  const canBeDoctor = doctorCapability(roles.roles);
  if (me && canBeDoctor(team.byId.get(me))) return { id: me, ready };
  return { id: team.members.find(canBeDoctor)?.id ?? null, ready };
}
