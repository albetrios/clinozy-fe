import { describe, expect, it } from 'vitest';

import type { BranchOption } from '@/shared/api/app/branches-api.ts';
import type { DirectoryRole } from '@/shared/api/app/directory-api.ts';
import { teamDoctor } from '@/tests/utils/appointment-doubles.ts';

import {
  bookableAt,
  bookingBranchId,
  branchReach,
  staffAtBranch,
  startingDoctorAt,
} from './appointment-form-branch.ts';

const MAIN = 'brn_main0000000000000000';
const NORTH = 'brn_north000000000000000';
const SOUTH = 'brn_south000000000000000';

/** Main first, then by name — the order `GET /app/branches/my` answers. */
const BRANCHES: Pick<BranchOption, 'id' | 'isMain'>[] = [
  { id: MAIN, isMain: true },
  { id: NORTH, isMain: false },
  { id: SOUTH, isMain: false },
];

const role = (id: string, preset: DirectoryRole['preset']) => ({ id, preset });
const ROLES = [
  role('rol_doctor', 'doctor'),
  role('rol_owner', 'owner'),
  role('rol_admin', 'admin'),
  role('rol_desk', 'front_desk'),
  role('rol_accounts', 'accountant'),
  role('rol_marketing', 'marketing'),
];

const member = (id: string, roleId: string, branchIds: string[]) =>
  teamDoctor({ id, name: id, roleIds: [roleId], branchIds });

const ACCOUNTANT = member('mem_accounts', 'rol_accounts', [MAIN, NORTH]);
const MARKETER = member('mem_marketing', 'rol_marketing', [MAIN]);
const DESK = member('mem_desk', 'rol_desk', [MAIN, NORTH]);
const DEV = member('mem_dev', 'rol_doctor', [MAIN]);
const NITIN = member('mem_nitin', 'rol_doctor', [NORTH]);
const OWNER = member('mem_owner', 'rol_owner', []);
const ADMIN = member('mem_admin', 'rol_admin', []);
/** By name, as the team reads: the accountant first. */
const TEAM = [ACCOUNTANT, ADMIN, DESK, DEV, MARKETER, NITIN];

describe('the branch a New booking starts at (bug 201)', () => {
  it('takes the one branch picked in the header', () => {
    expect(bookingBranchId(BRANCHES, [NORTH])).toBe(NORTH);
  });

  it('takes the first picked in branch order when several are', () => {
    expect(bookingBranchId(BRANCHES, [SOUTH, NORTH])).toBe(NORTH);
    expect(bookingBranchId(BRANCHES, [SOUTH, MAIN])).toBe(MAIN);
  });

  it('takes the main branch for every branch, else the first', () => {
    expect(bookingBranchId(BRANCHES, [])).toBe(MAIN);
    expect(bookingBranchId(BRANCHES.slice(1), [])).toBe(NORTH);
    expect(bookingBranchId([], [])).toBeNull();
  });

  it('ignores a branch closed since it was picked', () => {
    expect(bookingBranchId(BRANCHES, ['brn_closed00000000000000', SOUTH])).toBe(SOUTH);
  });
});

describe('who may be the doctor at a branch (bug 202)', () => {
  const reach = branchReach(ROLES);
  /** An admin who is a doctor too: every branch. */
  const DOCTOR_ADMIN = teamDoctor({
    id: 'mem_doctor_admin',
    name: 'mem_doctor_admin',
    roleIds: ['rol_doctor', 'rol_admin'],
    branchIds: [],
  });

  it('is a doctor who works there, and a doctor-owner or doctor-admin everywhere', () => {
    expect(reach(DEV, MAIN)).toBe(true);
    expect(reach(NITIN, MAIN)).toBe(false);
    expect(reach(OWNER, SOUTH)).toBe(true);
    expect(reach(DOCTOR_ADMIN, SOUTH)).toBe(true);
    expect(reach(undefined, MAIN)).toBe(false);
  });

  it('is never the front desk, an accountant, or an admin who is no doctor', () => {
    expect(reach(DESK, MAIN)).toBe(false);
    expect(reach(ACCOUNTANT, MAIN)).toBe(false);
    expect(reach(ADMIN, MAIN)).toBe(false);
  });

  it('lists the branch’s doctors, and keeps a doctor the draft holds who is not', () => {
    const listed = (branchId: string, heldId: string | null) =>
      staffAtBranch(TEAM, { branchId, heldId, reach: bookableAt(ROLES) });
    expect(listed(MAIN, null)).toEqual([ADMIN, DEV]);
    expect(listed(MAIN, NITIN.id)).toEqual([ADMIN, DEV, NITIN]);
    expect(listed(NORTH, null)).toEqual([ADMIN, NITIN]);
  });

  it('offers the owner and an admin who is no doctor at every branch — the server books them anywhere', () => {
    const bookable = bookableAt(ROLES);
    for (const branchId of [MAIN, NORTH, SOUTH]) {
      expect(bookable(ADMIN, branchId)).toBe(true);
      expect(bookable(OWNER, branchId)).toBe(true);
    }
    expect(bookable(DESK, MAIN)).toBe(false);
    expect(bookable(ACCOUNTANT, MAIN)).toBe(false);
    expect(bookable(NITIN, MAIN)).toBe(false);
  });

  it('never starts a visit on an admin who is no doctor, even the signed-in one', () => {
    for (const branchId of [MAIN, NORTH, SOUTH]) {
      expect(
        startingDoctorAt({
          branch: { id: branchId, defaultDoctorId: ADMIN.id },
          team: [ADMIN],
          roles: ROLES,
          me: ADMIN.id,
        }),
      ).toBeNull();
    }
  });
});

describe('the Doctor field when the roles are not known, and the clinic’s own roles (review items 3, 4)', () => {
  const CUSTOM_ROLES = [...ROLES, role('rol_senior', null)];
  /** A member at Main whose one role is the clinic’s own, no preset. */
  const SENIOR = member('mem_senior', 'rol_senior', [MAIN]);

  it('falls back to who works at the branch when the roles are not read — never an empty list', () => {
    const listed = staffAtBranch(TEAM, {
      branchId: MAIN,
      heldId: null,
      reach: bookableAt([]),
    });
    expect(listed).toEqual([ACCOUNTANT, DESK, DEV, MARKETER]);
    expect(
      staffAtBranch(TEAM, { branchId: NORTH, heldId: null, reach: bookableAt([]) }),
    ).toEqual([ACCOUNTANT, DESK, NITIN]);
  });

  it('starts on the branch’s default doctor without the roles, else on nobody', () => {
    const at = (defaultDoctorId: string | null) =>
      startingDoctorAt({
        branch: { id: MAIN, defaultDoctorId },
        team: TEAM,
        roles: [],
        me: DESK.id,
      });
    expect(at(DEV.id)).toBe(DEV.id);
    expect(at(NITIN.id)).toBeNull();
    expect(at(null)).toBeNull();
  });

  it('offers a member of the clinic’s own role where they work, and never starts on them', () => {
    const bookable = bookableAt(CUSTOM_ROLES);
    expect(bookable(SENIOR, MAIN)).toBe(true);
    expect(bookable(SENIOR, NORTH)).toBe(false);
    expect(bookable(DESK, MAIN)).toBe(false);
    expect(bookable(ACCOUNTANT, MAIN)).toBe(false);
    expect(bookable(MARKETER, MAIN)).toBe(false);
    expect(
      startingDoctorAt({
        branch: { id: MAIN, defaultDoctorId: SENIOR.id },
        team: [SENIOR],
        roles: CUSTOM_ROLES,
        me: SENIOR.id,
      }),
    ).toBeNull();
  });
});

describe('the doctor a New visit starts with (bug 199)', () => {
  const at = (id: string, defaultDoctorId: string | null = null) => ({
    id,
    defaultDoctorId,
  });

  it('is the branch’s default doctor', () => {
    expect(
      startingDoctorAt({ branch: at(MAIN, DEV.id), team: TEAM, roles: ROLES, me: null }),
    ).toBe(DEV.id);
  });

  it('skips a default who left, is not a doctor, or does not work there', () => {
    for (const fallback of ['mem_gone', DESK.id, NITIN.id]) {
      expect(
        startingDoctorAt({
          branch: at(MAIN, fallback),
          team: TEAM,
          roles: ROLES,
          me: null,
        }),
      ).toBe(DEV.id);
    }
  });

  it('is then the signed-in member when they may be the doctor there', () => {
    const team = [...TEAM, OWNER];
    expect(
      startingDoctorAt({ branch: at(NORTH), team, roles: ROLES, me: OWNER.id }),
    ).toBe(OWNER.id);
    // The front desk signed in is never the doctor.
    expect(startingDoctorAt({ branch: at(NORTH), team, roles: ROLES, me: DESK.id })).toBe(
      NITIN.id,
    );
  });

  it('is never an accountant or a marketer: nobody when no doctor works there', () => {
    const team = [ACCOUNTANT, MARKETER, DESK];
    expect(
      startingDoctorAt({ branch: at(MAIN), team, roles: ROLES, me: ACCOUNTANT.id }),
    ).toBeNull();
  });

  it('follows the branch: another branch, another doctor', () => {
    expect(
      startingDoctorAt({ branch: at(NORTH), team: TEAM, roles: ROLES, me: null }),
    ).toBe(NITIN.id);
    expect(
      startingDoctorAt({ branch: at(MAIN), team: TEAM, roles: ROLES, me: null }),
    ).toBe(DEV.id);
  });
});
