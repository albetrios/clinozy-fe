import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';

import type { OrganizationPermission } from '@/core/types/permissions.ts';
import type * as CsvModule from '@/lib/csv.ts';
import { presetOfRole } from '@/shared/api/app/access-contracts.ts';
import type * as BranchesApiModule from '@/shared/api/app/branches-api.ts';
import type { BranchOption } from '@/shared/api/app/branches-api.ts';
import type * as OrganizationApiModule from '@/shared/api/organization-api.ts';
import { HttpError } from '@/shared/errors/HttpError.ts';
import { notify } from '@/shared/notify/index.ts';
import { PRESET_CODES } from '@/tests/utils/app-preset-codes.ts';
import { member, PLATFORM_ROLES, SELF } from '@/tests/utils/team-doubles.ts';

import {
  renderUsersRoutes,
  resetUsersRoutes,
} from './__tests__/integration/users-test-router.tsx';
import { UsersPage } from './UsersPage.tsx';

// jsdom has no layout: pin the desktop tier, where rows are selectable.
vi.mock('@/shared/hooks/useViewportTier/index.ts', () => ({
  useViewportTier: () => 'desktop',
  readViewportTier: () => 'desktop',
}));

const api = vi.hoisted(() => ({
  listMembers: vi.fn(),
  listRoles: vi.fn(),
  getRolePermissions: vi.fn(),
  fetchActiveBranches: vi.fn(),
  downloadCsv: vi.fn(),
}));
vi.mock('@/shared/api/organization-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof OrganizationApiModule>()),
  listMembers: api.listMembers,
  listRoles: api.listRoles,
  getRolePermissions: api.getRolePermissions,
}));
const reachApi = vi.hoisted(() => ({ fetchMemberCodes: vi.fn() }));
vi.mock('./hooks/useRoleReach/reach-api.ts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ...reachApi,
}));
vi.mock('@/shared/api/app/branches-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof BranchesApiModule>()),
  fetchActiveBranches: api.fetchActiveBranches,
}));
vi.mock('@/lib/csv.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof CsvModule>()),
  downloadCsv: api.downloadCsv,
}));

const IN_A_WEEK = new Date(Date.now() + 7 * 86_400_000).toISOString();

/** An open branch, as the header picker reads it. */
const branchOption = (id: string, name: string, isMain: boolean): BranchOption => ({
  id,
  name,
  tone: isMain ? 'mint' : 'lav',
  isMain,
  opensAt: '10:00',
  closesAt: '19:00',
  workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
});
const ADAJAN = branchOption('brn_adajan000000000000000', 'Adajan', true);
const VESU = branchOption('brn_vesu00000000000000000', 'Vesu', false);

/** The roster: you (Riya — Front desk and Admin), a doctor, the owner and an invitation. */
const RIYA = member(
  'riya',
  SELF.email,
  [PLATFORM_ROLES.front_desk, PLATFORM_ROLES.admin],
  {
    userId: SELF.userId,
    name: 'Riya Shah',
    staffNumber: 12,
    phone: '+919825044120',
    branchIds: [ADAJAN.id, VESU.id],
  },
);
const REENAL = member('reenal', 'reenal@cresence.skin', PLATFORM_ROLES.doctor, {
  name: 'Dr. Reenal Chaniyara',
  staffNumber: 11,
  branchIds: [VESU.id],
});
const OWNER = member('owner', 'owner@clinic.com', PLATFORM_ROLES.owner, {
  name: 'Owen Owner',
  staffNumber: 1,
});
const INVITED = member('new', 'new@clinic.com', PLATFORM_ROLES.marketing, {
  status: 'invited',
  joinedAt: '',
  staffNumber: 13,
  invitation: { id: 'inv_new0000000000000000', expiresAt: IN_A_WEEK },
});

/** A role's codes, as clinozy-be provisions the preset it is. */
function codesOf(roleId: string) {
  const role = Object.values(PLATFORM_ROLES).find((each) => each.id === roleId);
  const preset = role ? presetOfRole(role) : null;
  return Promise.resolve(preset ? [...PRESET_CODES[preset]] : ['organization:read']);
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getRolePermissions.mockImplementation(codesOf);
  reachApi.fetchMemberCodes.mockReset();
  api.listMembers.mockResolvedValue({
    rows: [RIYA, REENAL, OWNER, INVITED],
    next: null,
    hasMore: false,
  });
  api.listRoles.mockResolvedValue({
    rows: Object.values(PLATFORM_ROLES),
    next: null,
    hasMore: false,
  });
  api.fetchActiveBranches.mockResolvedValue([ADAJAN, VESU]);
});
afterEach(() => resetUsersRoutes());

/** The Team's rows on screen, once loaded. */
async function rows() {
  await waitFor(() =>
    expect(screen.getAllByTestId('users-team-table-row').length).toBeGreaterThan(0),
  );
  return screen.getAllByTestId('users-team-table-row');
}

const rowOf = async (name: string) => {
  const found = (await rows()).find((row) => within(row).queryByText(name));
  if (!found) throw new Error(`no row for ${name}`);
  return found;
};

describe('UsersPage — the Team', () => {
  it('renders the room — toolbar, tabs and table — every membership with its roles', async () => {
    const { container } = renderUsersRoutes('/organization/acme/users', UsersPage);
    expect(await screen.findByTestId('users-page')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Users' })).toBeInTheDocument();
    expect(screen.getByTestId('users-team-table')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Team' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await rows()).toHaveLength(4);
    const riya = await rowOf('Riya Shah');
    expect(within(riya).getByText('#12')).toBeInTheDocument();
    expect(await within(riya).findByText('Front desk')).toBeInTheDocument();
    expect(within(riya).getByText('Admin')).toBeInTheDocument();
    expect(await within(riya).findByText('Vesu')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('says inside the table that a first read failed, never "No user matches", and tries again', async () => {
    api.listMembers.mockRejectedValueOnce(new Error('connection dropped'));
    renderUsersRoutes('/organization/acme/users', UsersPage);
    const alert = await within(await screen.findByTestId('users-team-table')).findByRole(
      'alert',
    );
    expect(alert).toHaveTextContent('Could not load data.');
    await userEvent
      .setup()
      .click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await rows()).toHaveLength(4);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says a refused read is not open to the role, with nothing to try again', async () => {
    api.listMembers.mockRejectedValue(
      new HttpError('HTTP 403', 403, '/tenancy/organization/memberships', 'GET', {
        error: { reason: 'missing_permission' },
      }),
    );
    renderUsersRoutes('/organization/acme/users', UsersPage);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This page isn’t open to your role');
    expect(within(alert).queryByRole('button')).toBeNull();
  });

  it('keeps the rows when a later read of the Team fails', async () => {
    const { queryClient } = renderUsersRoutes('/organization/acme/users', UsersPage);
    await rows();
    const reads = api.listMembers.mock.calls.length;
    api.listMembers.mockRejectedValue(new Error('connection dropped'));
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(api.listMembers.mock.calls.length).toBeGreaterThan(reads));
    expect(await rows()).toHaveLength(4);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows no branch UI with one open branch: no Branches column, no Branches filter', async () => {
    api.fetchActiveBranches.mockResolvedValue([ADAJAN]);
    renderUsersRoutes('/organization/acme/users', UsersPage);
    // Riya works at Adajan and Vesu; with Adajan the only open branch, no chip shows.
    const riya = await rowOf('Riya Shah');
    await waitFor(() => expect(api.fetchActiveBranches).toHaveBeenCalled());
    expect(within(riya).queryByText('Adajan')).toBeNull();
    expect(within(riya).queryByText('Vesu')).toBeNull();
    screen.getByTestId('users-team-filters-trigger').click();
    const apply = await screen.findByTestId('users-team-filters-apply');
    const panel = apply.closest('[data-radix-popper-content-wrapper], [role="dialog"]');
    if (!(panel instanceof HTMLElement)) throw new Error('the Filters panel');
    expect(within(panel).getByText('Status')).toBeInTheDocument();
    expect(within(panel).queryByText('Branches')).toBeNull();
  });

  it('shows an invitation as "Invited" (its expiry is the Status cell’s, TeamCells)', async () => {
    renderUsersRoutes('/organization/acme/users', UsersPage);
    const invited = await rowOf('new@clinic.com');
    expect(within(invited).getByText('Invited')).toBeInTheDocument();
  });

  it('offers no Delete on your own row or the owner’s — your own row offers Leave clinic', async () => {
    renderUsersRoutes('/organization/acme/users', UsersPage);
    const self = await rowOf('Riya Shah');
    expect(within(self).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(within(self).queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(
      within(self).getByRole('button', { name: 'Leave clinic' }),
    ).toBeInTheDocument();
    const owner = await rowOf('Owen Owner');
    expect(within(owner).queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(within(owner).queryByRole('button', { name: 'Leave clinic' })).toBeNull();
    const doctor = await rowOf('Dr. Reenal Chaniyara');
    expect(within(doctor).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(within(doctor).queryByRole('button', { name: 'Leave clinic' })).toBeNull();
  });

  it('filters by the URL’s role — its id — and searches in place', async () => {
    renderUsersRoutes(
      `/organization/acme/users?role=${PLATFORM_ROLES.doctor.id}`,
      UsersPage,
    );
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect(screen.getByText('Dr. Reenal Chaniyara')).toBeInTheDocument();
  });

  it('searches name, email, mobile or #ID from the URL', async () => {
    renderUsersRoutes('/organization/acme/users?q=%2311', UsersPage);
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect(screen.getByText('Dr. Reenal Chaniyara')).toBeInTheDocument();
  });

  it('says "No user matches" when a search finds nobody', async () => {
    renderUsersRoutes('/organization/acme/users?q=nobody-here', UsersPage);
    expect(await screen.findByText('No user matches')).toBeInTheDocument();
  });

  it('offers "New user" with membership:create and role:read, never with one alone', async () => {
    const { unmount } = renderUsersRoutes('/organization/acme/users', UsersPage);
    expect(await screen.findByTestId('users-team-new-user')).toBeInTheDocument();
    unmount();
    resetUsersRoutes();

    renderUsersRoutes('/organization/acme/users', UsersPage, {
      codes: ['organization:read', 'membership:read', 'membership:create'],
    });
    await rows();
    expect(screen.queryByTestId('users-team-new-user')).toBeNull();
    // Without membership:delete no row can be deleted either.
    const doctor = await rowOf('Dr. Reenal Chaniyara');
    expect(within(doctor).queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('exports the selected rows as CSV to whoever reads the Team', async () => {
    renderUsersRoutes('/organization/acme/users', UsersPage, {
      codes: ['organization:read', 'membership:read', 'role:read'],
    });
    fireEvent.click(within(await rowOf('Riya Shah')).getByRole('checkbox'));
    fireEvent.click(screen.getByTestId('users-team-table-bulk-export'));
    expect(api.downloadCsv).toHaveBeenCalledTimes(1);
    const [fileName, content] = api.downloadCsv.mock.calls[0] as [string, string];
    expect(fileName).toBe('users.csv');
    expect(content).toContain('Riya Shah · +91');
  });

  it('opens the member drawer — by its membership id — on a row click', async () => {
    const { router } = renderUsersRoutes('/organization/acme/users', UsersPage);
    const doctor = await rowOf('Dr. Reenal Chaniyara');
    within(doctor).getByText('Dr. Reenal Chaniyara').click();
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(
        `/organization/acme/users/${REENAL.id}/edit`,
      ),
    );
    expect(await screen.findByTestId('user-drawer')).toBeInTheDocument();
  });
});

/*
 * Iteration 19 #174: clinozy-be lets someone manage only people whose rights they hold
 * themselves. A "Manager" (Front desk's codes, every membership code and role:read) was offered
 * Edit and Delete on a doctor, and the server refused each.
 */
describe('UsersPage — people beyond the viewer’s reach (#174)', () => {
  const MANAGER: OrganizationPermission[] = [
    ...new Set<OrganizationPermission>([
      ...PRESET_CODES.front_desk,
      'membership:read',
      'membership:create',
      'membership:update',
      'membership:delete',
      'role:read',
    ]),
  ];
  const DESK = member('desk', 'desk@clinic.com', PLATFORM_ROLES.front_desk, {
    name: 'Dev Desk',
    staffNumber: 14,
    branchIds: [ADAJAN.id],
  });

  /** The drawer once its form is up (it starts afresh once the access is known). */
  const formUp = async () => {
    await screen.findByTestId('user-drawer-step-profile');
    return screen.getByTestId('user-drawer');
  };

  beforeEach(() => {
    api.listMembers.mockResolvedValue({
      rows: [RIYA, REENAL, OWNER, INVITED, DESK],
      next: null,
      hasMore: false,
    });
  });

  it('offers a manager no Delete on a doctor’s row, but on a front desk person’s', async () => {
    renderUsersRoutes('/organization/acme/users', UsersPage, { codes: MANAGER });
    const desk = await rowOf('Dev Desk');
    await waitFor(() =>
      expect(within(desk).getByRole('button', { name: 'Delete' })).toBeInTheDocument(),
    );
    const doctor = await rowOf('Dr. Reenal Chaniyara');
    expect(within(doctor).queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('opens a doctor’s drawer view only for the manager, with no Delete', async () => {
    renderUsersRoutes(`/organization/acme/users/${REENAL.id}/edit`, UsersPage, {
      codes: MANAGER,
    });
    const panel = await formUp();
    expect(
      await within(panel).findByText('View only · your role can’t change this'),
    ).toBeInTheDocument();
    expect(within(panel).queryByTestId('user-drawer-save')).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('lets the manager edit a front desk person — the same rights', async () => {
    renderUsersRoutes(`/organization/acme/users/${DESK.id}/edit`, UsersPage, {
      codes: MANAGER,
    });
    const panel = await formUp();
    expect(await within(panel).findByTestId('user-drawer-save')).toBeInTheDocument();
  });

  it('shows an admin the owner’s drawer read-only', async () => {
    renderUsersRoutes(`/organization/acme/users/${OWNER.id}/edit`, UsersPage, {
      codes: [...PRESET_CODES.admin],
    });
    const panel = await formUp();
    expect(
      await within(panel).findByText('View only · your role can’t change this'),
    ).toBeInTheDocument();
    expect(within(panel).queryByTestId('user-drawer-save')).toBeNull();
  });

  it('dims Doctor for the manager in New user, with the reason', async () => {
    renderUsersRoutes('/organization/acme/users/create', UsersPage, { codes: MANAGER });
    const panel = await formUp();
    expect(
      await within(panel).findByTestId('user-drawer-roles-beyond'),
    ).toHaveTextContent(/Doctor.*you can only give access you have yourself/);
    expect(within(panel).getByTestId('user-drawer-roles-beyond')).not.toHaveTextContent(
      'Front desk',
    );
  });

  it('offers nothing it cannot check: a role whose codes cannot be read', async () => {
    api.getRolePermissions.mockImplementation((roleId: string) =>
      roleId === PLATFORM_ROLES.front_desk.id
        ? Promise.reject(new Error('connection dropped'))
        : codesOf(roleId),
    );
    renderUsersRoutes('/organization/acme/users', UsersPage);
    const doctor = await rowOf('Dr. Reenal Chaniyara');
    await waitFor(() =>
      expect(within(doctor).getByRole('button', { name: 'Delete' })).toBeInTheDocument(),
    );
    expect(
      within(await rowOf('Dev Desk')).queryByRole('button', { name: 'Delete' }),
    ).toBeNull();
  });

  it('without role:read, offers Delete and checks the person’s own codes on the click', async () => {
    const user = userEvent.setup();
    const info = vi.spyOn(notify, 'info');
    reachApi.fetchMemberCodes.mockImplementation((membershipId: string) =>
      Promise.resolve(
        membershipId === REENAL.id
          ? [...PRESET_CODES.doctor]
          : [...PRESET_CODES.front_desk],
      ),
    );
    // A custom role: Front desk's codes and membership:read + delete, but not role:read.
    const codes: OrganizationPermission[] = [
      ...new Set<OrganizationPermission>([
        ...PRESET_CODES.front_desk,
        'membership:read',
        'membership:delete',
      ]),
    ];
    renderUsersRoutes('/organization/acme/users', UsersPage, { codes });
    const doctor = await rowOf('Dr. Reenal Chaniyara');
    // No member read on page load: one only for the Delete clicked.
    expect(reachApi.fetchMemberCodes).not.toHaveBeenCalled();
    await user.click(within(doctor).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(info).toHaveBeenCalledWith(
        'Dr. Reenal Chaniyara has access you don’t have · ask an admin',
      ),
    );
    expect(screen.queryByText('Delete this user?')).toBeNull();
    await user.click(
      within(await rowOf('Dev Desk')).getByRole('button', { name: 'Delete' }),
    );
    expect(await screen.findByText('Delete this user?')).toBeInTheDocument();
    expect(reachApi.fetchMemberCodes).toHaveBeenCalledTimes(2);
    info.mockRestore();
  });
});
