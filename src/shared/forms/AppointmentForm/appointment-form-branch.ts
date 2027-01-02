import type { AppointmentStaff } from '@/shared/api/app/appointments-contracts.ts';
import type { BranchOption } from '@/shared/api/app/branches-api.ts';
import type { DirectoryRole } from '@/shared/api/app/directory-api.ts';
import {
  doctorAtBranch,
  doctorCapability,
  EVERY_BRANCH_PRESETS,
} from '@/shared/api/app/doctor-roles.ts';

/*
 * Where a booking is made and who can be its doctor there (bugs 199, 201, 202): the branch a New
 * form starts at, whether a member may be the doctor at a branch, the team the Doctor field offers
 * at it, and the doctor a New form starts with.
 */

/** A team member as the branch rules read them. */
type BranchMember = Pick<AppointmentStaff, 'id' | 'roleIds' | 'branchIds'>;

/**
 * Whether a member may be a visit's doctor at a branch, over the organization's roles — the one
 * rule of {@link doctorAtBranch}: doctor-capable, and working there or holding the Owner or Admin
 * role, which reaches every branch. While no branch is known, any doctor-capable member may.
 * Build it once per role list and ask it per member.
 */
export function branchReach(
  roles: readonly Pick<DirectoryRole, 'id' | 'preset'>[],
): (member: BranchMember | undefined, branchId: string | null) => boolean {
  const canBeDoctor = doctorCapability(roles);
  const atBranch = doctorAtBranch(roles);
  return (member, branchId) =>
    branchId === null ? canBeDoctor(member) : atBranch(member, branchId);
}

/** Whether a member works at the branch — any branch while it is not known. */
const worksAt = (member: BranchMember, branchId: string | null) =>
  branchId === null || member.branchIds.includes(branchId);

/**
 * Whether the Doctor field offers a member at a branch (bug 202), as the server takes a doctor: a
 * doctor the branch reaches ({@link branchReach}); every owner and admin, whatever their presets
 * (the server books them at any branch); and a member who works there holding one of the clinic's
 * own roles (no preset) — the front desk, accountant and marketing presets stay out. Wider than
 * who a New form starts with: those are offered, never preselected. While the roles are not known
 * (their read failed or is on its way), everyone who works at the branch — never an empty list.
 */
export function bookableAt(
  roles: readonly Pick<DirectoryRole, 'id' | 'preset'>[],
): (member: BranchMember | undefined, branchId: string | null) => boolean {
  if (roles.length === 0) {
    return (member, branchId) => member !== undefined && worksAt(member, branchId);
  }
  const reach = branchReach(roles);
  const idsOf = (keep: (preset: DirectoryRole['preset']) => boolean) =>
    new Set(roles.filter((role) => keep(role.preset)).map((role) => role.id));
  const everyBranchRoleIds = idsOf(
    (preset) => preset !== null && EVERY_BRANCH_PRESETS.includes(preset),
  );
  const ownRoleIds = idsOf((preset) => preset === null);
  const holds = (member: BranchMember, roleIds: ReadonlySet<string>) =>
    member.roleIds.some((roleId) => roleIds.has(roleId));
  return (member, branchId) =>
    member !== undefined &&
    (reach(member, branchId) ||
      holds(member, everyBranchRoleIds) ||
      (holds(member, ownRoleIds) && worksAt(member, branchId)));
}

/**
 * The branch a New booking starts at (bug 201): the header's pick — one branch, that one; several,
 * the first of them in the branch order (the main branch first, when picked); every branch or none
 * picked, the member's main branch, else their first. Only open branches count; null while none are
 * known. Pass the header's open picks (`useBranchFilter().branchIds`).
 */
export function bookingBranchId(
  openBranches: readonly Pick<BranchOption, 'id' | 'isMain'>[],
  pickedBranchIds: readonly string[],
): string | null {
  const picked = openBranches.find((branch) => pickedBranchIds.includes(branch.id));
  if (picked) return picked.id;
  return openBranches.find((branch) => branch.isMain)?.id ?? openBranches[0]?.id ?? null;
}

/**
 * The team the Doctor field offers at a branch (bug 202): the doctors who work there, and every
 * owner and admin ({@link bookableAt}); a doctor the draft already holds who does not (an old visit's) stays listed, so
 * it is shown, never silently dropped.
 */
export function staffAtBranch(
  team: readonly AppointmentStaff[],
  context: {
    branchId: string | null;
    heldId: string | null;
    /** Who the field offers there: {@link bookableAt}. */
    reach: ReturnType<typeof bookableAt>;
  },
): AppointmentStaff[] {
  const { branchId, heldId, reach } = context;
  return team.filter((member) => member.id === heldId || reach(member, branchId));
}

/** What the starting doctor is picked from. */
export interface StartingDoctorContext {
  /** The branch the visit is booked at; undefined while it is not known. */
  branch: Pick<BranchOption, 'id' | 'defaultDoctorId'> | undefined;
  /** The active team. */
  team: readonly AppointmentStaff[];
  roles: readonly Pick<DirectoryRole, 'id' | 'preset'>[];
  /** The signed-in member's membership; null or undefined while unknown. */
  me: string | null | undefined;
}

/**
 * The doctor a New visit starts with when nobody handed one over (bug 199): the branch's default
 * doctor while they are on the team and may be the doctor there ({@link branchReach}); else the
 * signed-in member when they may be; else the first member who may; else nobody. Never an
 * accountant, a marketer, the front desk or a member of the clinic's own role. While the roles are
 * not known, the branch's default doctor working there, else nobody.
 */
export function startingDoctorAt({
  branch,
  team,
  roles,
  me,
}: StartingDoctorContext): string | null {
  const branchId = branch?.id ?? null;
  const byId = (id: string | null | undefined) =>
    id ? team.find((member) => member.id === id) : undefined;
  const fallback = byId(branch?.defaultDoctorId);
  // Roles not known: only the branch's default doctor is known to be one (the branch picks them
  // from its doctors), while they work there; else nobody.
  if (roles.length === 0) {
    return fallback && worksAt(fallback, branchId) ? fallback.id : null;
  }
  const reach = branchReach(roles);
  if (fallback && reach(fallback, branchId)) return fallback.id;
  const self = byId(me);
  if (self && reach(self, branchId)) return self.id;
  return team.find((member) => reach(member, branchId))?.id ?? null;
}
