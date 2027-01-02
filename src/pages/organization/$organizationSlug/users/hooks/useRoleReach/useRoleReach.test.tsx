import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as HttpApiModule from '@/core/http/api.ts';
import type { OrganizationPermission } from '@/core/types/permissions.ts';
import { presetOfRole } from '@/shared/api/app/access-contracts.ts';
import type * as OrganizationApiModule from '@/shared/api/organization-api.ts';
import { useOrganizationStore } from '@/shared/store/useOrganizationStore/index.ts';
import { PRESET_CODES } from '@/tests/utils/app-preset-codes.ts';
import { PLATFORM_ROLES } from '@/tests/utils/team-doubles.ts';

import type * as ReachApiModule from './reach-api.ts';
import { type ReachMember, rolesWithinReach, useRoleReach } from './useRoleReach.ts';

const http = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/core/http/api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof HttpApiModule>();
  return { ...actual, api: { ...actual.api, get: http.get } };
});

const api = vi.hoisted(() => ({ getRolePermissions: vi.fn() }));
const reachApi = vi.hoisted(() => ({ fetchMemberCodes: vi.fn() }));
vi.mock('./reach-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...reachApi,
}));
vi.mock('@/shared/api/organization-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof OrganizationApiModule>()),
  ...api,
}));

const { admin, doctor, front_desk: frontDesk, owner, senior } = PLATFORM_ROLES;

/** A role's codes, as clinozy-be provisions the preset it is. */
function codesOf(roleId: string) {
  const role = Object.values(PLATFORM_ROLES).find((each) => each.id === roleId);
  const preset = role ? presetOfRole(role) : null;
  return Promise.resolve(preset ? [...PRESET_CODES[preset]] : ['organization:read']);
}

/** The "Manager" of the bug: Front desk's codes, every membership code and `role:read`. */
const MANAGER_CODES: OrganizationPermission[] = [
  ...new Set<OrganizationPermission>([
    ...PRESET_CODES.front_desk,
    'membership:read',
    'membership:create',
    'membership:update',
    'membership:delete',
    'role:read',
  ]),
];

const ROLE_IDS = [admin.id, doctor.id, frontDesk.id, senior.id];

function renderReach(
  codes: readonly OrganizationPermission[],
  roleIds = ROLE_IDS,
  opened: ReachMember | null = null,
) {
  useOrganizationStore.getState().setOrganization('org_reach', 'reach');
  useOrganizationStore.getState().setPermissions([...codes]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useRoleReach(roleIds, opened), { wrapper });
}

/** A Team row the reach reads. */
const person = (
  roleIds: string[],
  flags: { isOwner?: boolean; isSelf?: boolean; membershipId?: string } = {},
): ReachMember => ({
  membershipId: flags.membershipId ?? 'mem_reach0000000000000000',
  roleIds,
  isOwner: flags.isOwner ?? false,
  isSelf: flags.isSelf ?? false,
});

beforeEach(() => {
  api.getRolePermissions.mockReset();
  api.getRolePermissions.mockImplementation(codesOf);
  reachApi.fetchMemberCodes.mockReset();
});
afterEach(() => useOrganizationStore.getState().clearPermissions());

describe('rolesWithinReach', () => {
  const codes = new Map([
    ['rol_small', ['lead:read']],
    ['rol_big', ['lead:read', 'payment:read']],
  ]);
  const holds = (code: string) => code === 'lead:read';

  it('holds a role only when every one of its codes is held', () => {
    expect(rolesWithinReach(['rol_small'], (id) => codes.get(id), holds)).toBe(true);
    expect(rolesWithinReach(['rol_big'], (id) => codes.get(id), holds)).toBe(false);
    expect(rolesWithinReach(['rol_small', 'rol_big'], (id) => codes.get(id), holds)).toBe(
      false,
    );
  });

  it('counts a role whose codes are unknown as out of reach', () => {
    expect(rolesWithinReach(['rol_unknown'], (id) => codes.get(id), holds)).toBe(false);
  });
});

describe('useRoleReach (#174)', () => {
  it('a manager may not give Doctor, nor manage a doctor — but a front desk person, yes', async () => {
    const { result } = renderReach(MANAGER_CODES);
    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(result.current.canGiveRole(doctor.id)).toBe(false);
    expect(result.current.canGiveRole(admin.id)).toBe(false);
    expect(result.current.canGiveRole(frontDesk.id)).toBe(true);
    expect(result.current.canManageMember(person([doctor.id]))).toBe(false);
    // The same or fewer rights stays manageable.
    expect(result.current.canManageMember(person([frontDesk.id]))).toBe(true);
    // One role beyond reach is enough to say no.
    expect(result.current.canManageMember(person([frontDesk.id, doctor.id]))).toBe(false);
  });

  it('the owner’s codes reach every role and everyone below them', async () => {
    const { result } = renderReach(PRESET_CODES.owner);
    await waitFor(() => expect(result.current.resolved).toBe(true));
    for (const roleId of ROLE_IDS) expect(result.current.canGiveRole(roleId)).toBe(true);
    expect(result.current.canManageMember(person([admin.id]))).toBe(true);
    expect(result.current.canManageMember(person([doctor.id]))).toBe(true);
  });

  it('never lets anyone else change the owner’s row — an admin sees it read-only', async () => {
    const { result } = renderReach(PRESET_CODES.admin);
    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(result.current.canManageMember(person([owner.id], { isOwner: true }))).toBe(
      false,
    );
    // The owner's own row is theirs.
    const { result: own } = renderReach(PRESET_CODES.owner);
    await waitFor(() => expect(own.current.resolved).toBe(true));
    expect(
      own.current.canManageMember(person([owner.id], { isOwner: true, isSelf: true })),
    ).toBe(true);
  });

  it('fails closed while the codes load: nothing offered until they answer', async () => {
    const gate: { answer?: (codes: string[]) => void } = {};
    api.getRolePermissions.mockImplementation(
      () =>
        new Promise<string[]>((resolve) => {
          gate.answer = resolve;
        }),
    );
    const { result } = renderReach(PRESET_CODES.owner, [frontDesk.id]);
    expect(result.current.resolved).toBe(false);
    expect(result.current.canGiveRole(frontDesk.id)).toBe(false);
    expect(result.current.canManageMember(person([frontDesk.id]))).toBe(false);
    gate.answer?.(['organization:read']);
    await waitFor(() => expect(result.current.canGiveRole(frontDesk.id)).toBe(true));
  });

  it('counts a role whose codes cannot be read as not offered, and is still resolved', async () => {
    api.getRolePermissions.mockRejectedValue(new Error('connection dropped'));
    const { result } = renderReach(PRESET_CODES.owner, [senior.id]);
    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(result.current.canGiveRole(senior.id)).toBe(false);
    expect(result.current.canManageMember(person([senior.id]))).toBe(false);
  });

  describe('without role:read — each member’s own codes, read only when asked', () => {
    const NO_ROLE_READ: OrganizationPermission[] = [
      ...PRESET_CODES.front_desk,
      'membership:read',
      'membership:delete',
    ];
    const doctorRow = person([doctor.id], { membershipId: 'mem_doctor000000000000000' });
    const deskRow = person([frontDesk.id], { membershipId: 'mem_desk00000000000000000' });
    const memberCodes = (membershipId: string) =>
      Promise.resolve(
        membershipId === doctorRow.membershipId
          ? [...PRESET_CODES.doctor]
          : [...PRESET_CODES.front_desk],
      );

    it('reads no role and no member on its own: a row is not known yet, never refused', async () => {
      const { result } = renderReach(NO_ROLE_READ);
      await waitFor(() => expect(result.current.resolved).toBe(true));
      expect(api.getRolePermissions).not.toHaveBeenCalled();
      expect(reachApi.fetchMemberCodes).not.toHaveBeenCalled();
      expect(result.current.canGiveRole(frontDesk.id)).toBe(false);
      expect(result.current.canManageMember(deskRow)).toBeUndefined();
      expect(result.current.canManageMember({ ...deskRow, isSelf: true })).toBe(true);
    });

    it('answers a Delete by the member’s own codes: a front desk person yes, a doctor no', async () => {
      reachApi.fetchMemberCodes.mockImplementation(memberCodes);
      const { result } = renderReach(NO_ROLE_READ);
      await waitFor(() => expect(result.current.resolved).toBe(true));
      await expect(result.current.confirmManage(deskRow)).resolves.toBe(true);
      await expect(result.current.confirmManage(doctorRow)).resolves.toBe(false);
      expect(reachApi.fetchMemberCodes).toHaveBeenCalledTimes(2);
      // Read once: the answer is now known on the row.
      await waitFor(() => expect(result.current.canManageMember(doctorRow)).toBe(false));
    });

    it('reads the opened member and waits for them — unresolved until they answer', async () => {
      const gate: { answer?: (codes: string[]) => void } = {};
      reachApi.fetchMemberCodes.mockImplementation(
        () =>
          new Promise<string[]>((resolve) => {
            gate.answer = resolve;
          }),
      );
      const { result } = renderReach(NO_ROLE_READ, ROLE_IDS, doctorRow);
      await waitFor(() => expect(reachApi.fetchMemberCodes).toHaveBeenCalled());
      expect(result.current.resolved).toBe(false);
      expect(result.current.canManageMember(doctorRow)).toBeUndefined();
      gate.answer?.([...PRESET_CODES.doctor]);
      await waitFor(() => expect(result.current.resolved).toBe(true));
      expect(result.current.canManageMember(doctorRow)).toBe(false);
    });

    it('counts a member whose codes cannot be read as beyond reach once opened', async () => {
      reachApi.fetchMemberCodes.mockRejectedValue(new Error('connection dropped'));
      const { result } = renderReach(NO_ROLE_READ, ROLE_IDS, deskRow);
      await waitFor(() => expect(result.current.resolved).toBe(true));
      expect(result.current.canManageMember(deskRow)).toBe(false);
    });

    it('compares known codes only: a code this build does not know yet is left out on both sides', async () => {
      // The server ships a code first (`lab:run`); the viewer's codes hold only known ones, so
      // counting it would lock every viewer out. The member's codes are read through the wire.
      const actual = await vi.importActual<typeof ReachApiModule>('./reach-api.ts');
      reachApi.fetchMemberCodes.mockImplementation(actual.fetchMemberCodes);
      http.get.mockResolvedValue({
        data: { permission_codes: [...PRESET_CODES.front_desk, 'lab:run'] },
      });
      const { result } = renderReach(NO_ROLE_READ);
      await waitFor(() => expect(result.current.resolved).toBe(true));
      await expect(result.current.confirmManage(deskRow)).resolves.toBe(true);
    });
  });
});
