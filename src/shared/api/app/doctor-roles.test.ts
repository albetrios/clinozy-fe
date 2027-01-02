import { describe, expect, it } from 'vitest';

import type { Role } from './app-schema.ts';
import { DOCTOR_PRESETS, doctorAtBranch, doctorCapability } from './doctor-roles.ts';

const role = (id: string, preset: Role | null) => ({ id, preset });
const ROLES = [
  role('rol_doctor', 'doctor'),
  role('rol_owner', 'owner'),
  role('rol_admin', 'admin'),
  role('rol_accountant', 'accountant'),
  role('rol_marketing', 'marketing'),
  role('rol_front_desk', 'front_desk'),
  role('rol_own', null),
];
const member = (...roleIds: string[]) => ({ roleIds });

describe('doctorCapability', () => {
  const canBeDoctor = doctorCapability(ROLES);

  it('is true for a Doctor or an Owner, whatever else they hold', () => {
    expect(canBeDoctor(member('rol_doctor'))).toBe(true);
    expect(canBeDoctor(member('rol_owner'))).toBe(true);
    expect(canBeDoctor(member('rol_accountant', 'rol_doctor'))).toBe(true);
  });

  it('is false for an accountant, a marketer, the front desk, a clinic’s own role or nobody', () => {
    expect(canBeDoctor(member('rol_accountant'))).toBe(false);
    expect(canBeDoctor(member('rol_marketing'))).toBe(false);
    expect(canBeDoctor(member('rol_front_desk'))).toBe(false);
    expect(canBeDoctor(member('rol_own'))).toBe(false);
    expect(canBeDoctor(member())).toBe(false);
    expect(canBeDoctor(undefined)).toBe(false);
  });

  it('makes nobody a doctor while the roles are not known', () => {
    expect(doctorCapability([])(member('rol_doctor'))).toBe(false);
  });

  it('names exactly the doctor presets', () => {
    expect(DOCTOR_PRESETS).toEqual(['doctor', 'owner']);
  });
});

describe('doctorAtBranch', () => {
  const canDoctorAt = doctorAtBranch(ROLES);
  const at = (roleIds: string[], branchIds: string[]) => ({ roleIds, branchIds });

  it('is a doctor who works at the branch', () => {
    expect(canDoctorAt(at(['rol_doctor'], ['brn_main']), 'brn_main')).toBe(true);
    expect(canDoctorAt(at(['rol_doctor'], ['brn_main']), 'brn_north')).toBe(false);
  });

  it('takes an Owner, or an Admin who is also a doctor, at every branch (branch:read)', () => {
    expect(canDoctorAt(at(['rol_owner'], []), 'brn_north')).toBe(true);
    expect(canDoctorAt(at(['rol_doctor', 'rol_admin'], []), 'brn_north')).toBe(true);
  });

  it('never an admin who is no doctor, an accountant, or nobody', () => {
    expect(canDoctorAt(at(['rol_admin'], ['brn_main']), 'brn_main')).toBe(false);
    expect(canDoctorAt(at(['rol_accountant'], ['brn_main']), 'brn_main')).toBe(false);
    expect(canDoctorAt(undefined, 'brn_main')).toBe(false);
  });
});
