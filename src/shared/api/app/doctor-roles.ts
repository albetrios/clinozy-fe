import type { Role } from './app-schema.ts';
import type { DirectoryMember, DirectoryRole } from './directory-api.ts';

/**
 * The preset roles whose members may be the doctor on a record — a visit, a walk-in, a
 * prescription, a treatment: Doctor, and Owner (in a small clinic the owner is its doctor). Never
 * an accountant, a marketer, the front desk or any of the clinic's own roles (bugs 156, 199).
 */
export const DOCTOR_PRESETS: readonly Role[] = ['doctor', 'owner'];

/**
 * Whether a member may be a record's doctor, over the organization's roles (`GET /app/roles`,
 * every member reads them): the member holds a role whose preset is one of
 * {@link DOCTOR_PRESETS}. Build it once per role list and ask it per member; a role list not read
 * yet (or not readable) makes nobody a doctor.
 */
export function doctorCapability(
  roles: readonly Pick<DirectoryRole, 'id' | 'preset'>[],
): (member: Pick<DirectoryMember, 'roleIds'> | undefined) => boolean {
  const doctorRoleIds = new Set(
    roles
      .filter((role) => role.preset !== null && DOCTOR_PRESETS.includes(role.preset))
      .map((role) => role.id),
  );
  return (member) => member?.roleIds.some((roleId) => doctorRoleIds.has(roleId)) ?? false;
}

/**
 * The presets that see every branch (`branch:read`, Owner and Admin by default): the server lets
 * their members be a visit's doctor at any branch, not only the branches they work at (#202).
 * A clinic's own role given `branch:read` is not known here (`GET /app/roles` carries no
 * permissions), so its member counts only at their own branches — the safe side.
 */
export const EVERY_BRANCH_PRESETS: readonly Role[] = ['owner', 'admin'];

/**
 * Whether a member may be the doctor of a visit at a branch, as the server will take it: a member
 * of the active team ({@link doctorCapability}) who works at that branch, or who holds a role that
 * sees every branch ({@link EVERY_BRANCH_PRESETS}). One rule for every candidate — the usual
 * doctor, the branch's default doctor, the signed-in member, the first doctor found — so one who
 * left, is suspended (not on the team) or works elsewhere is passed over.
 */
export function doctorAtBranch(
  roles: readonly Pick<DirectoryRole, 'id' | 'preset'>[],
): (
  member: Pick<DirectoryMember, 'roleIds' | 'branchIds'> | undefined,
  branchId: string,
) => boolean {
  const canBeDoctor = doctorCapability(roles);
  const everyBranchRoleIds = new Set(
    roles
      .filter(
        (role) => role.preset !== null && EVERY_BRANCH_PRESETS.includes(role.preset),
      )
      .map((role) => role.id),
  );
  return (member, branchId) =>
    member !== undefined &&
    canBeDoctor(member) &&
    (member.branchIds.includes(branchId) ||
      member.roleIds.some((roleId) => everyBranchRoleIds.has(roleId)));
}
